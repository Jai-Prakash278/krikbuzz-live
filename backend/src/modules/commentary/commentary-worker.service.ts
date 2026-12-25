import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { AiConfig } from '../../config/ai.config';
import { AI_PROVIDER, AiProvider, AiProviderError } from '../ai/interfaces/ai-provider.interface';
import { DEMO_MATCH_ID } from '../matches/demo-squads.data';
import {
  Ball,
  CommentarySource,
  CommentaryStatus,
} from '../matches/entities/ball.entity';
import { RealtimeGatewayService } from '../realtime/services/realtime-gateway.service';
import {
  COMMENTARY_PROMPT_VERSION,
  COMMENTARY_RESPONSE_SCHEMA,
  COMMENTARY_SYSTEM_INSTRUCTION,
} from './commentary.prompt';
import {
  CommentaryDeliveryFact,
  validateCommentaryBatchResponse,
} from './commentary-validator';

const MAX_COMMENTARY_ATTEMPTS = 2;

export interface CommentaryBatchRunResult {
  processed: number;
  generated: number;
  fallback: number;
  skippedReason?: string;
}

/**
 * Bounded PostgreSQL-backed asynchronous worker for batched AI commentary.
 *
 * - Never blocks DeliveryProcessorService or the cricket simulator.
 * - Never holds DB transactions/locks during outbound Gemini calls.
 * - Skips background AI calls when zero WebSocket viewers are connected to preserve free-tier quota.
 * - Falls back cleanly to deterministic TEMPLATE commentary when quota or AI is unavailable.
 */
@Injectable()
export class CommentaryWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CommentaryWorkerService.name);
  private intervalHandle: NodeJS.Timeout | null = null;
  private isProcessing = false;
  private activeRun: Promise<CommentaryBatchRunResult> | null = null;
  private isShuttingDown = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    @Inject(AI_PROVIDER)
    private readonly aiProvider: AiProvider,
    private readonly realtimeGateway: RealtimeGatewayService,
  ) {}

  onModuleInit(): void {
    const aiCfg = this.configService.getOrThrow<AiConfig>('ai');
    if (!aiCfg.commentaryEnabled) {
      this.logger.log('Asynchronous AI commentary worker is disabled');
      return;
    }
    this.start(aiCfg.commentaryPollIntervalMs);
  }

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;
    this.stop();
    if (this.activeRun) {
      await this.activeRun;
    }
  }

  start(pollIntervalMs: number): void {
    if (this.intervalHandle) return;
    this.intervalHandle = setInterval(() => {
      void this.processBatch(DEMO_MATCH_ID, { requireViewers: true });
    }, pollIntervalMs);
    this.intervalHandle.unref();
    this.logger.log(
      `AI commentary worker started (poll=${pollIntervalMs}ms, match='${DEMO_MATCH_ID}')`,
    );
  }

  stop(): void {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  async processBatch(
    matchId: string = DEMO_MATCH_ID,
    options: { requireViewers?: boolean; forceFlush?: boolean } = {},
  ): Promise<CommentaryBatchRunResult> {
    if (this.isProcessing || this.isShuttingDown) {
      return { processed: 0, generated: 0, fallback: 0, skippedReason: 'BUSY' };
    }

    if (!this.aiProvider.isConfigured()) {
      return { processed: 0, generated: 0, fallback: 0, skippedReason: 'UNCONFIGURED' };
    }

    if (options.requireViewers && this.realtimeGateway.getConnectionCount() === 0) {
      return { processed: 0, generated: 0, fallback: 0, skippedReason: 'NO_VIEWERS' };
    }

    const aiCfg = this.configService.getOrThrow<AiConfig>('ai');

    this.isProcessing = true;
    this.activeRun = (async (): Promise<CommentaryBatchRunResult> => {
      try {
        // Expire stale old pending balls to FALLBACK so we never burn quota on old backlog
        const staleCutoff = new Date(Date.now() - aiCfg.commentaryMaxPendingAgeMs);
        await this.dataSource
          .createQueryBuilder()
          .update(Ball)
          .set({
            commentaryStatus: CommentaryStatus.FALLBACK,
            commentarySource: CommentarySource.TEMPLATE,
            commentaryUpdatedAt: new Date(),
          })
          .where('match_id = :matchId', { matchId })
          .andWhere('commentary_status = :pending', { pending: CommentaryStatus.PENDING })
          .andWhere('created_at < :staleCutoff', { staleCutoff })
          .execute();

        const pendingBalls = await this.dataSource
          .getRepository(Ball)
          .createQueryBuilder('ball')
          .innerJoinAndSelect('ball.batter', 'batter')
          .innerJoinAndSelect('ball.bowler', 'bowler')
          .where('ball.match_id = :matchId', { matchId })
          .andWhere('ball.commentary_status = :pending', {
            pending: CommentaryStatus.PENDING,
          })
          .andWhere('ball.commentary_attempts < :maxAttempts', {
            maxAttempts: MAX_COMMENTARY_ATTEMPTS,
          })
          .orderBy('ball.seq', 'ASC')
          .take(aiCfg.commentaryBatchSize)
          .getMany();

        if (pendingBalls.length === 0) {
          return { processed: 0, generated: 0, fallback: 0, skippedReason: 'EMPTY' };
        }

        const oldestAgeMs = Date.now() - pendingBalls[0].createdAt.getTime();
        if (
          !options.forceFlush &&
          pendingBalls.length < aiCfg.commentaryBatchSize &&
          oldestAgeMs < aiCfg.commentaryMaxWaitMs
        ) {
          return { processed: 0, generated: 0, fallback: 0, skippedReason: 'WAITING_FOR_BATCH' };
        }

        const ballIds = pendingBalls.map((b) => b.id);
        await this.dataSource
          .createQueryBuilder()
          .update(Ball)
          .set({ commentaryAttempts: () => '"commentary_attempts" + 1' })
          .whereInIds(ballIds)
          .execute();

        const facts: CommentaryDeliveryFact[] = pendingBalls.map((b) => ({
          seq: Number(b.seq),
          cycleNumber: Number(b.cycleNumber),
          inningsNumber: Number(b.inningsNumber),
          outcome: b.outcome,
          batterName: b.batter.name,
          bowlerName: b.bowler.name,
          batterRuns: Number(b.batterRuns),
          extraRuns: Number(b.extraRuns),
          totalRuns: Number(b.totalRuns),
          isWicket: b.isWicket,
          scoreAfter: Number(b.scoreAfter),
          wicketsAfter: Number(b.wicketsAfter),
        }));

        // Outbound Gemini call runs completely OUTSIDE any DB transaction or row lock
        let aiText: string;
        let modelName: string;
        let durationMs: number;
        try {
          const response = await this.aiProvider.generateText({
            purpose: 'BALL_COMMENTARY',
            systemInstruction: COMMENTARY_SYSTEM_INSTRUCTION,
            userContent: JSON.stringify({ matchId, deliveries: facts }),
            responseMimeType: 'application/json',
            responseJsonSchema: COMMENTARY_RESPONSE_SCHEMA,
            temperature: 0.2,
            maxOutputTokens: Math.min(2048, 96 * facts.length + 128),
          });
          aiText = response.text;
          modelName = response.model;
          durationMs = response.durationMs;
        } catch (error: unknown) {
          const category = error instanceof AiProviderError ? error.category : 'UNKNOWN';
          this.logger.warn(
            `Commentary batch unavailable (match=${matchId}, count=${facts.length}, reason=${category})`,
          );
          await this.markFallbackIfExhausted(pendingBalls, category === 'QUOTA_EXCEEDED');
          return { processed: facts.length, generated: 0, fallback: facts.length };
        }

        const validated = validateCommentaryBatchResponse(aiText, facts);
        const now = new Date();
        const updatesToBroadcast: Array<{
          cycleNumber: number;
          seq: number;
          commentary: string;
          updatedAt: string;
        }> = [];

        // Persist valid entries atomically without overwriting already-GENERATED commentary
        await this.dataSource.transaction(async (manager) => {
          for (const ball of pendingBalls) {
            const seq = Number(ball.seq);
            const generatedText = validated.validBySeq.get(seq);

            if (generatedText) {
              const res = await manager
                .createQueryBuilder()
                .update(Ball)
                .set({
                  commentary: generatedText,
                  commentarySource: CommentarySource.AI,
                  commentaryStatus: CommentaryStatus.GENERATED,
                  commentaryModel: modelName,
                  commentaryUpdatedAt: now,
                })
                .where('id = :id', { id: ball.id })
                .andWhere('commentary_status IN (:...statuses)', {
                  statuses: [CommentaryStatus.PENDING, CommentaryStatus.FALLBACK],
                })
                .execute();

              if ((res.affected ?? 0) > 0) {
                updatesToBroadcast.push({
                  cycleNumber: Number(ball.cycleNumber),
                  seq,
                  commentary: generatedText,
                  updatedAt: now.toISOString(),
                });
              }
            } else {
              await manager
                .createQueryBuilder()
                .update(Ball)
                .set({
                  commentaryStatus: CommentaryStatus.FALLBACK,
                  commentarySource: CommentarySource.TEMPLATE,
                  commentaryUpdatedAt: now,
                })
                .where('id = :id', { id: ball.id })
                .andWhere('commentary_status = :pending', {
                  pending: CommentaryStatus.PENDING,
                })
                .execute();
            }
          }
        });

        // Broadcast ONLY after persistence commits
        for (const item of updatesToBroadcast) {
          this.realtimeGateway.broadcastMatchEvent({
            type: 'commentary',
            matchId,
            cycleNumber: item.cycleNumber,
            seq: item.seq,
            commentary: item.commentary,
            source: 'AI',
            updatedAt: item.updatedAt,
          });
        }

        this.logger.log(
          `Commentary batch processed (prompt=${COMMENTARY_PROMPT_VERSION}, match=${matchId}, model=${modelName}, durationMs=${durationMs}, generated=${updatesToBroadcast.length}, fallback=${validated.rejectedSeqs.length})`,
        );

        return {
          processed: facts.length,
          generated: updatesToBroadcast.length,
          fallback: facts.length - updatesToBroadcast.length,
        };
      } finally {
        this.isProcessing = false;
        this.activeRun = null;
      }
    })();

    return this.activeRun;
  }

  private async markFallbackIfExhausted(balls: Ball[], forceFallback: boolean): Promise<void> {
    const now = new Date();
    const idsToFallback = balls
      .filter((b) => forceFallback || Number(b.commentaryAttempts) + 1 >= MAX_COMMENTARY_ATTEMPTS)
      .map((b) => b.id);

    if (idsToFallback.length === 0) return;

    await this.dataSource
      .createQueryBuilder()
      .update(Ball)
      .set({
        commentaryStatus: CommentaryStatus.FALLBACK,
        commentarySource: CommentarySource.TEMPLATE,
        commentaryUpdatedAt: now,
      })
      .whereInIds(idsToFallback)
      .andWhere('commentary_status = :pending', { pending: CommentaryStatus.PENDING })
      .execute();
  }
}
