import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { AiConfig } from '../../config/ai.config';
import { BallCommittedEvent } from '../matches/events/ball-committed.event';
import { BallEventBusService } from '../matches/events/ball-event-bus.service';
import {
  InningsSummaryStatus,
} from './entities/innings-summary.entity';
import { extractReturningRows, InningsSummaryService } from './innings-summary.service';

/**
 * Post-commit listener and bounded recovery worker for AI innings summaries.
 *
 * - Never blocks BallEventBusService, DeliveryProcessorService, or WebSocket ball broadcasts.
 * - Uses bounded recovery batches; historical missing summaries are backfilled as
 *   deterministic FALLBACK only (zero automatic Gemini quota burn on historical backlog).
 */
@Injectable()
export class InningsSummaryWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InningsSummaryWorkerService.name);
  private unsubscribeBus: (() => void) | null = null;
  private intervalHandle: NodeJS.Timeout | null = null;
  private isRecovering = false;
  private isShuttingDown = false;
  private readonly activeTasks = new Set<Promise<void>>();
  private readonly maxConcurrentAutoTasks = 2;

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    private readonly ballEventBus: BallEventBusService,
    private readonly summaryService: InningsSummaryService,
  ) {}

  onModuleInit(): void {
    const aiCfg = this.configService.getOrThrow<AiConfig>('ai');
    if (!aiCfg.inningsSummaryEnabled) {
      this.logger.log('Automatic innings summary worker is disabled');
      return;
    }

    this.unsubscribeBus = this.ballEventBus.subscribe((event) => {
      this.handleBallCommitted(event);
    });

    this.intervalHandle = setInterval(() => {
      void this.runRecoverySweep();
    }, aiCfg.inningsSummaryPollIntervalMs);
    this.intervalHandle.unref();

    // Non-blocking startup recovery sweep
    this.trackTask(this.runRecoverySweep());
    this.logger.log(
      `Innings summary worker started (poll=${aiCfg.inningsSummaryPollIntervalMs}ms, maxAge=${aiCfg.inningsSummaryMaxAgeMs}ms, lease=${aiCfg.inningsSummaryLeaseMs}ms)`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
    if (this.unsubscribeBus) {
      this.unsubscribeBus();
      this.unsubscribeBus = null;
    }
    if (this.activeTasks.size > 0) {
      await Promise.allSettled(Array.from(this.activeTasks));
    }
  }

  handleBallCommitted(event: BallCommittedEvent): void {
    if (!event.inningsCompleted || this.isShuttingDown) {
      return;
    }

    if (this.activeTasks.size >= this.maxConcurrentAutoTasks) {
      this.logger.warn(
        JSON.stringify({
          event: 'innings_summary.auto_deferred_concurrency',
          matchId: event.matchId,
          cycleNumber: event.cycleNumber,
          inningsNumber: event.inningsNumber,
          activeTasks: this.activeTasks.size,
        }),
      );
      return;
    }

    const task = this.summaryService
      .handleCompletedInningsAuto(
        event.matchId,
        event.cycleNumber,
        event.inningsNumber,
        new Date(event.committedAt),
      )
      .catch((error: unknown) => {
        // Isolate errors strictly from BallEventBusService and ball broadcasting
        this.logger.warn(
          `Innings summary trigger failed (match=${event.matchId}, cycle=${event.cycleNumber}, inn=${event.inningsNumber}): ${
            error instanceof Error ? error.name : 'unknown'
          }`,
        );
      });

    this.trackTask(task);
  }

  /**
   * Bounded recovery sweep:
   * 1. Recovers abandoned PROCESSING jobs with expired leases back to FALLBACK (never stuck forever).
   * 2. Expires stale PENDING jobs older than `inningsSummaryMaxAgeMs` to FALLBACK.
   * 3. Backfills a bounded batch of completed innings missing summary rows as deterministic FALLBACK.
   */
  async runRecoverySweep(): Promise<{
    expiredLeasesRecovered: number;
    stalePendingFallback: number;
    missingBackfilled: number;
  }> {
    if (this.isRecovering || this.isShuttingDown) {
      return {
        expiredLeasesRecovered: 0,
        stalePendingFallback: 0,
        missingBackfilled: 0,
      };
    }

    const aiCfg = this.configService.getOrThrow<AiConfig>('ai');
    const now = new Date();
    const staleCutoff = new Date(now.getTime() - aiCfg.inningsSummaryMaxAgeMs);

    this.isRecovering = true;
    try {
      // 1. Recover expired PROCESSING leases safely back to FALLBACK (keeping readable deterministic content)
      const rawRecovered: unknown = await this.dataSource.query(
        `WITH expired AS (
          SELECT "id" FROM "innings_summaries"
          WHERE "status" = 'PROCESSING'
            AND "lease_expires_at" <= $1
            AND "source" <> 'AI'
          ORDER BY "lease_expires_at" ASC
          LIMIT $2
          FOR UPDATE SKIP LOCKED
        )
        UPDATE "innings_summaries" s
        SET "status" = 'FALLBACK',
            "source" = 'TEMPLATE',
            "processing_token" = NULL,
            "lease_expires_at" = NULL,
            "next_attempt_at" = NULL,
            "failure_code" = 'LEASE_EXPIRED',
            "updated_at" = $1
        FROM expired e
        WHERE s."id" = e."id"
        RETURNING s."id"`,
        [now, aiCfg.inningsSummaryRecoveryBatchSize],
      );
      const recoveredRows = extractReturningRows<{ id: string }>(rawRecovered);

      // 2. Resolve stale PENDING rows without spending Gemini quota
      const rawStale: unknown = await this.dataSource.query(
        `WITH stale AS (
          SELECT "id" FROM "innings_summaries"
          WHERE "status" = 'PENDING'
            AND "created_at" < $1
            AND "source" <> 'AI'
          ORDER BY "created_at" ASC
          LIMIT $2
          FOR UPDATE SKIP LOCKED
        )
        UPDATE "innings_summaries" s
        SET "status" = 'FALLBACK',
            "source" = 'TEMPLATE',
            "failure_code" = 'STALE_AGE_WINDOW',
            "next_attempt_at" = NULL,
            "updated_at" = $3
        FROM stale st
        WHERE s."id" = st."id"
        RETURNING s."id"`,
        [staleCutoff, aiCfg.inningsSummaryRecoveryBatchSize, now],
      );
      const staleRows = extractReturningRows<{ id: string }>(rawStale);

      // 3. Backfill bounded batch of completed innings lacking any summary row (deterministic TEMPLATE only)
      const missingInnings = await this.dataSource.query<
        Array<{ match_id: string; cycle_number: number; innings_number: number }>
      >(
        `SELECT i."match_id", i."cycle_number", i."innings_number"
         FROM "innings" i
         LEFT JOIN "innings_summaries" s
           ON s."match_id" = i."match_id"
          AND s."cycle_number" = i."cycle_number"
          AND s."innings_number" = i."innings_number"
         WHERE i."status" = 'COMPLETED'
           AND s."id" IS NULL
         ORDER BY i."completed_at" DESC NULLS LAST
         LIMIT $1`,
        [aiCfg.inningsSummaryRecoveryBatchSize],
      );

      let missingBackfilled = 0;
      for (const row of missingInnings) {
        if (this.isShuttingDown) break;
        const { created } = await this.summaryService.ensureSummaryRecord(
          row.match_id,
          Number(row.cycle_number),
          Number(row.innings_number),
          InningsSummaryStatus.FALLBACK,
        );
        if (created) {
          missingBackfilled += 1;
        }
      }

      if (recoveredRows.length > 0 || staleRows.length > 0 || missingBackfilled > 0) {
        this.logger.log(
          JSON.stringify({
            event: 'innings_summary.recovery_sweep',
            expiredLeasesRecovered: recoveredRows.length,
            stalePendingFallback: staleRows.length,
            missingBackfilled,
          }),
        );
      }

      return {
        expiredLeasesRecovered: recoveredRows.length,
        stalePendingFallback: staleRows.length,
        missingBackfilled,
      };
    } catch (error: unknown) {
      this.logger.warn(
        `Innings summary recovery sweep error: ${error instanceof Error ? error.name : 'unknown'}`,
      );
      return {
        expiredLeasesRecovered: 0,
        stalePendingFallback: 0,
        missingBackfilled: 0,
      };
    } finally {
      this.isRecovering = false;
    }
  }

  private trackTask(task: Promise<unknown>): void {
    const wrapped = task.then(
      () => undefined,
      () => undefined,
    );
    this.activeTasks.add(wrapped);
    void wrapped.finally(() => {
      this.activeTasks.delete(wrapped);
    });
  }
}
