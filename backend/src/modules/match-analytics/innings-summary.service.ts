import { randomUUID } from 'crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { performance } from 'perf_hooks';
import { DataSource, Repository } from 'typeorm';
import { AiConfig } from '../../config/ai.config';
import { AI_PROVIDER, AiProvider, AiProviderError } from '../ai/interfaces/ai-provider.interface';
import { Innings } from '../matches/entities/innings.entity';
import { Match } from '../matches/entities/match.entity';
import { InningsStatus } from '../matches/enums/match.enums';
import { RealtimeGatewayService } from '../realtime/services/realtime-gateway.service';
import {
  InningsSummariesListResponseDto,
  InningsSummaryGenerateResponseDto,
  toInningsSummaryDto,
} from './dto/innings-summary.dto';
import {
  InningsSummary,
  InningsSummarySource,
  InningsSummaryStatus,
} from './entities/innings-summary.entity';
import { buildDeterministicInningsSummary } from './innings-summary-fallback';
import {
  INNINGS_SUMMARY_PROMPT_VERSION,
  INNINGS_SUMMARY_RESPONSE_SCHEMA,
  INNINGS_SUMMARY_SYSTEM_INSTRUCTION,
} from './innings-summary.prompt';
import { validateInningsSummaryResponse } from './innings-summary-validator';
import { MatchAnalyticsService } from './match-analytics.service';

export interface ClaimedSummaryJob {
  id: string;
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  processingToken: string;
  leaseExpiresAt: Date;
  previousStatus: InningsSummaryStatus;
  attempts: number;
  recoveredExpiredLease: boolean;
}

const MAX_SUMMARY_ATTEMPTS = 2;

/**
 * Unwraps TypeORM/pg raw query results for `INSERT`/`UPDATE ... RETURNING`.
 * With `pg`, TypeORM returns `[rows, affectedCount]` for `UPDATE ... RETURNING`
 * and `rows` for `INSERT ... RETURNING`; this handles both forms safely.
 */
export function extractReturningRows<T>(result: unknown): T[] {
  if (!Array.isArray(result)) {
    return [];
  }
  if (result.length === 2 && Array.isArray(result[0]) && typeof result[1] === 'number') {
    return result[0] as T[];
  }
  return result as T[];
}

/**
 * Coordinates persistent innings summaries, atomic fenced job claiming,
 * deterministic fallbacks, Gemini generation, and post-commit WS broadcasts.
 *
 * Crash-safety note: Database ownership (`processing_token` + `lease_expires_at`)
 * prevents duplicate active processing and stale worker writes. It does not guarantee
 * exactly-once external provider execution across hard process crashes.
 */
@Injectable()
export class InningsSummaryService implements OnModuleDestroy {
  private readonly logger = new Logger(InningsSummaryService.name);
  private readonly activeManualTasks = new Set<Promise<void>>();
  private isShuttingDown = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    private readonly analyticsService: MatchAnalyticsService,
    private readonly realtimeGateway: RealtimeGatewayService,
    @Inject(AI_PROVIDER)
    private readonly aiProvider: AiProvider,
    @InjectRepository(Match)
    private readonly matchRepository: Repository<Match>,
    @InjectRepository(Innings)
    private readonly inningsRepository: Repository<Innings>,
    @InjectRepository(InningsSummary)
    private readonly summaryRepository: Repository<InningsSummary>,
  ) {}

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;
    if (this.activeManualTasks.size > 0) {
      await Promise.allSettled(Array.from(this.activeManualTasks));
    }
  }

  async getSummariesForCycle(
    matchId: string,
    requestedCycle?: number,
  ): Promise<InningsSummariesListResponseDto> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
      select: { id: true, currentCycle: true },
    });
    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const cycleNumber = requestedCycle ?? Number(match.currentCycle);
    const rows = await this.summaryRepository.find({
      where: { matchId, cycleNumber },
      order: { inningsNumber: 'ASC' },
    });

    return {
      matchId,
      cycleNumber,
      summaries: rows.map(toInningsSummaryDto),
    };
  }

  /**
   * Idempotently ensures a completed innings has a persisted summary row
   * seeded immediately with deterministic verified content.
   */
  async ensureSummaryRecord(
    matchId: string,
    cycleNumber: number,
    inningsNumber: number,
    initialStatus: InningsSummaryStatus.PENDING | InningsSummaryStatus.FALLBACK,
  ): Promise<{ summary: InningsSummary; created: boolean; aggregationMs: number }> {
    const existing = await this.summaryRepository.findOne({
      where: { matchId, cycleNumber, inningsNumber },
    });
    if (existing) {
      return { summary: existing, created: false, aggregationMs: 0 };
    }

    const aggStart = performance.now();
    const { innings, snapshot } = await this.analyticsService.computeCompletedInningsSnapshot(
      matchId,
      cycleNumber,
      inningsNumber,
    );
    const aggregationMs = Math.round((performance.now() - aggStart) * 100) / 100;
    const fallback = buildDeterministicInningsSummary(snapshot);

    const rawInserted: unknown = await this.dataSource.query(
      `INSERT INTO "innings_summaries" (
        "match_id", "innings_id", "cycle_number", "innings_number", "as_of_seq",
        "status", "source", "summary", "highlights", "stats_snapshot", "attempts"
      ) VALUES ($1, $2, $3, $4, $5, $6, 'TEMPLATE', $7, $8::jsonb, $9::jsonb, 0)
      ON CONFLICT ("match_id", "cycle_number", "innings_number") DO NOTHING
      RETURNING "id"`,
      [
        matchId,
        innings.id,
        cycleNumber,
        inningsNumber,
        snapshot.asOfSeq,
        initialStatus,
        fallback.summary,
        JSON.stringify(fallback.highlights),
        JSON.stringify(snapshot),
      ],
    );
    const inserted = extractReturningRows<{ id: string }>(rawInserted);

    const summary = await this.summaryRepository.findOneByOrFail({
      matchId,
      cycleNumber,
      inningsNumber,
    });

    const created = inserted.length > 0;
    if (created) {
      this.logger.log(
        JSON.stringify({
          event: 'innings_summary.created',
          matchId,
          cycleNumber,
          inningsNumber,
          asOfSeq: snapshot.asOfSeq,
          status: summary.status,
          aggregationMs,
        }),
      );
      this.broadcastSummary(summary);
    }

    return { summary, created, aggregationMs };
  }

  /**
   * Atomically claims an eligible PENDING, FALLBACK (when manualUpgrade=true),
   * or expired-lease PROCESSING summary job using a unique fencing token.
   */
  async claimJob(
    matchId: string,
    cycleNumber: number,
    inningsNumber: number,
    options: { allowFallbackUpgrade?: boolean; leaseMs?: number; now?: Date } = {},
  ): Promise<ClaimedSummaryJob | null> {
    const aiCfg = this.configService.getOrThrow<AiConfig>('ai');
    const leaseMs = options.leaseMs ?? aiCfg.inningsSummaryLeaseMs;
    const now = options.now ?? new Date();
    const leaseExpiresAt = new Date(now.getTime() + leaseMs);
    const token = randomUUID();

    const allowedStatuses = options.allowFallbackUpgrade
      ? [InningsSummaryStatus.PENDING, InningsSummaryStatus.FALLBACK, InningsSummaryStatus.FAILED]
      : [InningsSummaryStatus.PENDING];

    const ignoreNextAttemptWait = Boolean(options.allowFallbackUpgrade);

    // Atomic conditional UPDATE with pre-update status check to detect expired-lease recovery
    const rawRows: unknown = await this.dataSource.query(
      `WITH target AS (
        SELECT "id", "status" AS prev_status,
               ("status" = 'PROCESSING' AND "lease_expires_at" <= $5) AS was_expired_lease
        FROM "innings_summaries"
        WHERE "match_id" = $1
          AND "cycle_number" = $2
          AND "innings_number" = $3
          AND "source" <> 'AI'
          AND (
            ("status" = ANY($4::innings_summary_status_enum[]) AND ($8::boolean = true OR "next_attempt_at" IS NULL OR "next_attempt_at" <= $5))
            OR ("status" = 'PROCESSING' AND "lease_expires_at" <= $5)
          )
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "innings_summaries" s
      SET "status" = 'PROCESSING',
          "processing_token" = $6,
          "lease_expires_at" = $7,
          "attempts" = s."attempts" + 1,
          "updated_at" = $5
      FROM target t
      WHERE s."id" = t."id"
      RETURNING s."id", s."match_id", s."cycle_number", s."innings_number",
                s."processing_token", s."lease_expires_at", s."attempts",
                t.prev_status, t.was_expired_lease`,
      [
        matchId,
        cycleNumber,
        inningsNumber,
        allowedStatuses,
        now,
        token,
        leaseExpiresAt,
        ignoreNextAttemptWait,
      ],
    );
    const rows = extractReturningRows<{
      id: string;
      match_id: string;
      cycle_number: number;
      innings_number: number;
      processing_token: string;
      lease_expires_at: Date;
      attempts: number;
      prev_status: InningsSummaryStatus;
      was_expired_lease: boolean;
    }>(rawRows);

    if (!rows || rows.length === 0) {
      this.logger.log(
        JSON.stringify({
          event: 'innings_summary.claim_skipped',
          matchId,
          cycleNumber,
          inningsNumber,
        }),
      );
      return null;
    }

    const row = rows[0];
    if (row.was_expired_lease) {
      this.logger.warn(
        JSON.stringify({
          event: 'innings_summary.lease_recovered',
          matchId,
          cycleNumber,
          inningsNumber,
          attempts: Number(row.attempts),
        }),
      );
    } else {
      this.logger.log(
        JSON.stringify({
          event: 'innings_summary.claimed',
          matchId,
          cycleNumber,
          inningsNumber,
          attempts: Number(row.attempts),
        }),
      );
    }

    return {
      id: row.id,
      matchId: row.match_id,
      cycleNumber: Number(row.cycle_number),
      inningsNumber: Number(row.innings_number),
      processingToken: row.processing_token,
      leaseExpiresAt: new Date(row.lease_expires_at),
      previousStatus: row.prev_status,
      attempts: Number(row.attempts),
      recoveredExpiredLease: Boolean(row.was_expired_lease),
    };
  }

  /**
   * Executes a claimed AI generation job completely outside DB transactions/locks.
   * Completion writes are fenced by `processing_token` and never downgrade an AI summary.
   */
  async executeClaimedJob(job: ClaimedSummaryJob): Promise<InningsSummary | null> {
    const current = await this.summaryRepository.findOne({ where: { id: job.id } });
    if (!current || current.source === InningsSummarySource.AI) {
      return current;
    }

    if (!this.aiProvider.isConfigured()) {
      return this.finalizeFallback(job, 'UNCONFIGURED');
    }

    const providerStart = performance.now();
    try {
      const response = await this.aiProvider.generateText({
        purpose: 'INNINGS_SUMMARY',
        systemInstruction: INNINGS_SUMMARY_SYSTEM_INSTRUCTION,
        userContent: JSON.stringify({ snapshot: current.statsSnapshot }),
        responseMimeType: 'application/json',
        responseJsonSchema: INNINGS_SUMMARY_RESPONSE_SCHEMA,
        temperature: 0.2,
        maxOutputTokens: 512,
      });
      const providerDurationMs = Math.round((performance.now() - providerStart) * 100) / 100;

      const validated = validateInningsSummaryResponse(response.text, current.statsSnapshot);
      if (!validated.valid || !validated.summary || !validated.highlights) {
        return this.finalizeFallback(job, validated.reason ?? 'INVALID_OUTPUT', providerDurationMs);
      }

      const now = new Date();
      const rawUpdated: unknown = await this.dataSource.query(
        `UPDATE "innings_summaries"
         SET "status" = 'GENERATED',
             "source" = 'AI',
             "summary" = $3,
             "highlights" = $4::jsonb,
             "model" = $5,
             "processing_token" = NULL,
             "lease_expires_at" = NULL,
             "next_attempt_at" = NULL,
             "failure_code" = NULL,
             "generated_at" = $6,
             "updated_at" = $6
         WHERE "id" = $1
           AND "processing_token" = $2
           AND "status" = 'PROCESSING'
           AND "source" <> 'AI'
         RETURNING "id"`,
        [
          job.id,
          job.processingToken,
          validated.summary,
          JSON.stringify(validated.highlights),
          response.model,
          now,
        ],
      );
      const updated = extractReturningRows<{ id: string }>(rawUpdated);

      if (!updated || updated.length === 0) {
        this.logger.warn(
          JSON.stringify({
            event: 'innings_summary.stale_write_rejected',
            matchId: job.matchId,
            cycleNumber: job.cycleNumber,
            inningsNumber: job.inningsNumber,
          }),
        );
        return null;
      }

      const saved = await this.summaryRepository.findOneByOrFail({ id: job.id });
      this.logger.log(
        JSON.stringify({
          event: 'innings_summary.generated',
          promptVersion: INNINGS_SUMMARY_PROMPT_VERSION,
          matchId: job.matchId,
          cycleNumber: job.cycleNumber,
          inningsNumber: job.inningsNumber,
          model: response.model,
          providerDurationMs,
        }),
      );
      this.broadcastSummary(saved);
      return saved;
    } catch (error: unknown) {
      const providerDurationMs = Math.round((performance.now() - providerStart) * 100) / 100;
      const code =
        error instanceof AiProviderError ? error.category : 'PROVIDER_ERROR';
      return this.finalizeFallback(job, code, providerDurationMs);
    }
  }

  /**
   * Transitions a fenced PROCESSING job back to FALLBACK (preserving readable deterministic content).
   * If attempts remain and error is transient, keeps FALLBACK readable with `next_attempt_at`.
   */
  async finalizeFallback(
    job: ClaimedSummaryJob,
    failureCode: string,
    providerDurationMs?: number,
  ): Promise<InningsSummary | null> {
    const now = new Date();
    const shouldScheduleRetry =
      job.attempts < MAX_SUMMARY_ATTEMPTS &&
      (failureCode === 'TIMEOUT' || failureCode === 'PROVIDER_UNAVAILABLE');
    const nextAttemptAt = shouldScheduleRetry
      ? new Date(now.getTime() + 15_000)
      : null;

    const rawUpdated: unknown = await this.dataSource.query(
      `UPDATE "innings_summaries"
       SET "status" = 'FALLBACK',
           "source" = 'TEMPLATE',
           "processing_token" = NULL,
           "lease_expires_at" = NULL,
           "next_attempt_at" = $3,
           "failure_code" = $4,
           "updated_at" = $5
       WHERE "id" = $1
         AND "processing_token" = $2
         AND "status" = 'PROCESSING'
         AND "source" <> 'AI'
       RETURNING "id"`,
      [job.id, job.processingToken, nextAttemptAt, failureCode.slice(0, 64), now],
    );
    const updated = extractReturningRows<{ id: string }>(rawUpdated);

    if (!updated || updated.length === 0) {
      return null;
    }

    const saved = await this.summaryRepository.findOneByOrFail({ id: job.id });
    this.logger.warn(
      JSON.stringify({
        event: 'innings_summary.fallback',
        matchId: job.matchId,
        cycleNumber: job.cycleNumber,
        inningsNumber: job.inningsNumber,
        reason: failureCode,
        ...(providerDurationMs !== undefined ? { providerDurationMs } : {}),
      }),
    );
    this.broadcastSummary(saved);
    return saved;
  }

  /**
   * Public workflow for authenticated manual AI summary upgrade (POST .../generate).
   * Returns synchronously with ALREADY_GENERATED / ALREADY_PROCESSING / QUEUED
   * and executes Gemini asynchronously so the HTTP response never stalls on the provider.
   */
  async requestManualUpgrade(
    matchId: string,
    cycleNumber: number,
    inningsNumber: number,
  ): Promise<{ httpStatus: 200 | 202; body: InningsSummaryGenerateResponseDto }> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
      select: { id: true },
    });
    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const innings = await this.inningsRepository.findOne({
      where: { matchId, cycleNumber, inningsNumber },
    });
    if (!innings) {
      throw new NotFoundException(
        `Innings ${inningsNumber} for match '${matchId}' cycle ${cycleNumber} not found`,
      );
    }
    if (innings.status !== InningsStatus.COMPLETED) {
      throw new ConflictException(
        'Only completed innings are eligible for AI summary generation',
      );
    }

    const { summary } = await this.ensureSummaryRecord(
      matchId,
      cycleNumber,
      inningsNumber,
      InningsSummaryStatus.FALLBACK,
    );

    if (
      summary.status === InningsSummaryStatus.GENERATED &&
      summary.source === InningsSummarySource.AI
    ) {
      return {
        httpStatus: 200,
        body: {
          accepted: true,
          outcome: 'ALREADY_GENERATED',
          summary: toInningsSummaryDto(summary),
        },
      };
    }

    const job = await this.claimJob(matchId, cycleNumber, inningsNumber, {
      allowFallbackUpgrade: true,
    });

    if (!job) {
      const latest = await this.summaryRepository.findOneByOrFail({
        matchId,
        cycleNumber,
        inningsNumber,
      });
      return {
        httpStatus: 200,
        body: {
          accepted: true,
          outcome:
            latest.status === InningsSummaryStatus.GENERATED
              ? 'ALREADY_GENERATED'
              : 'ALREADY_PROCESSING',
          summary: toInningsSummaryDto(latest),
        },
      };
    }

    const processingRow = await this.summaryRepository.findOneByOrFail({ id: job.id });
    this.broadcastSummary(processingRow);

    // Execute Gemini strictly asynchronously outside the HTTP request
    if (!this.isShuttingDown) {
      const task = this.executeClaimedJob(job)
        .then(() => undefined)
        .catch((error: unknown) => {
          this.logger.warn(
            `Async manual summary upgrade failed for match=${matchId} cycle=${cycleNumber} inn=${inningsNumber}: ${
              error instanceof Error ? error.name : 'unknown'
            }`,
          );
        });
      this.activeManualTasks.add(task);
      void task.finally(() => {
        this.activeManualTasks.delete(task);
      });
    }

    return {
      httpStatus: 202,
      body: {
        accepted: true,
        outcome: 'QUEUED',
        summary: toInningsSummaryDto(processingRow),
      },
    };
  }

  /**
   * Automatic post-commit workflow for a newly completed innings.
   * Respects match-specific viewer gating and freshness window.
   */
  async handleCompletedInningsAuto(
    matchId: string,
    cycleNumber: number,
    inningsNumber: number,
    completedAt: Date | null,
  ): Promise<void> {
    const aiCfg = this.configService.getOrThrow<AiConfig>('ai');
    const ageMs = completedAt ? Date.now() - completedAt.getTime() : 0;
    const isFresh = ageMs <= aiCfg.inningsSummaryMaxAgeMs;
    const hasMatchViewers = this.realtimeGateway.getMatchConnectionCount(matchId) > 0;
    const eligibleForAi = isFresh && hasMatchViewers && this.aiProvider.isConfigured();

    const { summary } = await this.ensureSummaryRecord(
      matchId,
      cycleNumber,
      inningsNumber,
      eligibleForAi ? InningsSummaryStatus.PENDING : InningsSummaryStatus.FALLBACK,
    );

    if (summary.source === InningsSummarySource.AI) {
      return;
    }

    if (!eligibleForAi) {
      const reason = !isFresh
        ? 'STALE_AGE_WINDOW'
        : !hasMatchViewers
          ? 'NO_MATCH_VIEWERS'
          : 'UNCONFIGURED';
      if (summary.status === InningsSummaryStatus.PENDING) {
        await this.markPendingAsFallback(summary.id, reason);
      }
      return;
    }

    const job = await this.claimJob(matchId, cycleNumber, inningsNumber, {
      allowFallbackUpgrade: false,
    });
    if (!job) {
      return;
    }
    await this.executeClaimedJob(job);
  }

  async markPendingAsFallback(id: string, reason: string): Promise<void> {
    const now = new Date();
    const rawRes: unknown = await this.dataSource.query(
      `UPDATE "innings_summaries"
       SET "status" = 'FALLBACK',
           "source" = 'TEMPLATE',
           "failure_code" = $2,
           "next_attempt_at" = NULL,
           "updated_at" = $3
       WHERE "id" = $1
         AND "status" = 'PENDING'
         AND "source" <> 'AI'
       RETURNING "id"`,
      [id, reason.slice(0, 64), now],
    );
    const res = extractReturningRows<{ id: string }>(rawRes);
    if (res.length > 0) {
      const saved = await this.summaryRepository.findOneByOrFail({ id });
      this.logger.log(
        JSON.stringify({
          event: 'innings_summary.fallback',
          matchId: saved.matchId,
          cycleNumber: saved.cycleNumber,
          inningsNumber: saved.inningsNumber,
          reason,
        }),
      );
      this.broadcastSummary(saved);
    }
  }

  broadcastSummary(entity: InningsSummary): void {
    this.realtimeGateway.broadcastMatchEvent({
      type: 'innings_summary',
      matchId: entity.matchId,
      cycleNumber: Number(entity.cycleNumber),
      inningsNumber: Number(entity.inningsNumber),
      asOfSeq: Number(entity.asOfSeq),
      status: entity.status,
      source: entity.source,
      summary: entity.summary,
      highlights: [entity.highlights[0], entity.highlights[1], entity.highlights[2]],
      updatedAt: entity.updatedAt.toISOString(),
    });
  }
}
