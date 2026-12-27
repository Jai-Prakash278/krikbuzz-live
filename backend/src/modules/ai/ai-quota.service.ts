import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { AiConfig } from '../../config/ai.config';

export type AiPurpose =
  | 'CHAT_MODERATION'
  | 'BALL_COMMENTARY'
  | 'MATCH_QA'
  | 'INNINGS_SUMMARY'
  | 'PLAYER_ANALYSIS';

export interface QuotaReservation {
  allowed: boolean;
  reason?: 'COOLDOWN' | 'MINUTE_LIMIT' | 'DAILY_TOTAL_LIMIT' | 'DAILY_PURPOSE_LIMIT';
  usageDate?: string;
}

const MINUTE_WINDOW_MS = 60_000;
const INTERACTIVE_MINUTE_RESERVE = 2;

export function getPacificUsageDate(now: Date = new Date()): string {
  // America/Los_Angeles handles PST/PDT daylight-saving transitions accurately
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

/**
 * Shared application-level AI quota manager across chat moderation, commentary, Q&A, and retries.
 *
 * Persistence note: daily counts persist in PostgreSQL (`ai_quota_usage`) across restarts.
 * Local quota accounting cannot observe usage from other apps sharing the same Google project.
 */
@Injectable()
export class AiQuotaService {
  private readonly logger = new Logger(AiQuotaService.name);
  private readonly minuteTimestamps: number[] = [];
  private cooldownUntilMs = 0;

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
  ) {}

  getBudgets(): {
    dailyTotalBudget: number;
    minuteTotalBudget: number;
    dailyCommentaryBudget: number;
    dailyChatModerationBudget: number;
    dailyMatchQaBudget: number;
    dailyInningsSummaryBudget: number;
    dailyPlayerAnalysisBudget: number;
    dailyRetryReserve: number;
    quotaCooldownMs: number;
  } {
    const cfg = this.configService.getOrThrow<AiConfig>('ai');
    return {
      dailyTotalBudget: cfg.dailyTotalBudget,
      minuteTotalBudget: cfg.minuteTotalBudget,
      dailyCommentaryBudget: cfg.dailyCommentaryBudget,
      dailyChatModerationBudget: cfg.dailyChatModerationBudget,
      dailyMatchQaBudget: cfg.dailyMatchQaBudget,
      dailyInningsSummaryBudget: cfg.dailyInningsSummaryBudget,
      dailyPlayerAnalysisBudget: cfg.dailyPlayerAnalysisBudget,
      dailyRetryReserve: cfg.dailyRetryReserve,
      quotaCooldownMs: cfg.quotaCooldownMs,
    };
  }

  triggerCooldown(nowMs: number = Date.now()): void {
    const { quotaCooldownMs } = this.getBudgets();
    this.cooldownUntilMs = Math.max(this.cooldownUntilMs, nowMs + quotaCooldownMs);
    this.logger.warn(`AI quota cooldown engaged for ${quotaCooldownMs}ms`);
  }

  isInCooldown(nowMs: number = Date.now()): boolean {
    return nowMs < this.cooldownUntilMs;
  }

  async tryReserve(
    purpose: AiPurpose,
    isRetry: boolean = false,
    now: Date = new Date(),
  ): Promise<QuotaReservation> {
    const nowMs = now.getTime();
    if (this.isInCooldown(nowMs)) {
      return { allowed: false, reason: 'COOLDOWN' };
    }

    const budgets = this.getBudgets();

    // 1. Atomic in-memory rolling 60s minute check (prioritize interactive purposes over commentary)
    const cutoff = nowMs - MINUTE_WINDOW_MS;
    while (this.minuteTimestamps.length > 0 && this.minuteTimestamps[0] <= cutoff) {
      this.minuteTimestamps.shift();
    }

    const isBackgroundPurpose =
      purpose === 'BALL_COMMENTARY' ||
      purpose === 'INNINGS_SUMMARY' ||
      purpose === 'PLAYER_ANALYSIS';
    const effectiveMinuteLimit = isBackgroundPurpose
      ? Math.max(1, budgets.minuteTotalBudget - INTERACTIVE_MINUTE_RESERVE)
      : budgets.minuteTotalBudget;

    if (this.minuteTimestamps.length >= effectiveMinuteLimit) {
      return { allowed: false, reason: 'MINUTE_LIMIT' };
    }

    // Reserve minute slot synchronously to prevent concurrent bursts bypassing RPM
    this.minuteTimestamps.push(nowMs);

    const usageDate = getPacificUsageDate(now);
    const bucketPurpose = isRetry ? 'RETRY_RESERVE' : purpose;
    const purposeBudget = this.getPurposeDailyBudget(bucketPurpose, budgets);

    // 2. Short atomic PostgreSQL transaction — releases DB lock BEFORE external Gemini call!
    try {
      const reserved = await this.dataSource.transaction<QuotaReservation>(async (manager) => {
        // Ensure both rows exist cleanly
        await manager.query(
          `INSERT INTO "ai_quota_usage" ("usage_date", "purpose", "used_count")
           VALUES ($1, 'TOTAL', 0), ($1, $2, 0)
           ON CONFLICT ("usage_date", "purpose") DO NOTHING`,
          [usageDate, bucketPurpose],
        );

        const purposeRows = await manager.query<Array<{ used_count: number }>>(
          `UPDATE "ai_quota_usage"
           SET "used_count" = "used_count" + 1, "updated_at" = now()
           WHERE "usage_date" = $1 AND "purpose" = $2 AND "used_count" < $3
           RETURNING "used_count"`,
          [usageDate, bucketPurpose, purposeBudget],
        );

        if (!purposeRows || purposeRows.length === 0) {
          return { allowed: false, reason: 'DAILY_PURPOSE_LIMIT', usageDate };
        }

        const totalRows = await manager.query<Array<{ used_count: number }>>(
          `UPDATE "ai_quota_usage"
           SET "used_count" = "used_count" + 1, "updated_at" = now()
           WHERE "usage_date" = $1 AND "purpose" = 'TOTAL' AND "used_count" < $2
           RETURNING "used_count"`,
          [usageDate, budgets.dailyTotalBudget],
        );

        if (!totalRows || totalRows.length === 0) {
          // Throw sentinel so transaction rolls back the purpose increment atomically
          throw new Error('DAILY_TOTAL_LIMIT_EXCEEDED');
        }

        return { allowed: true, usageDate };
      });

      if (!reserved.allowed) {
        this.releaseMinuteSlot(nowMs);
      }
      return reserved;
    } catch (error: unknown) {
      this.releaseMinuteSlot(nowMs);
      if (error instanceof Error && error.message === 'DAILY_TOTAL_LIMIT_EXCEEDED') {
        return { allowed: false, reason: 'DAILY_TOTAL_LIMIT', usageDate };
      }
      throw error;
    }
  }

  async getUsageSnapshot(now: Date = new Date()): Promise<Record<string, number>> {
    const usageDate = getPacificUsageDate(now);
    const rows = await this.dataSource.query<Array<{ purpose: string; used_count: number }>>(
      `SELECT "purpose", "used_count" FROM "ai_quota_usage" WHERE "usage_date" = $1`,
      [usageDate],
    );
    const result: Record<string, number> = {};
    for (const row of rows) {
      result[row.purpose] = Number(row.used_count);
    }
    return result;
  }

  resetMemoryStateForTests(): void {
    this.minuteTimestamps.length = 0;
    this.cooldownUntilMs = 0;
  }

  private getPurposeDailyBudget(
    bucket: string,
    budgets: ReturnType<AiQuotaService['getBudgets']>,
  ): number {
    switch (bucket) {
      case 'BALL_COMMENTARY':
        return budgets.dailyCommentaryBudget;
      case 'CHAT_MODERATION':
        return budgets.dailyChatModerationBudget;
      case 'MATCH_QA':
        return budgets.dailyMatchQaBudget;
      case 'INNINGS_SUMMARY':
        return budgets.dailyInningsSummaryBudget;
      case 'PLAYER_ANALYSIS':
        return budgets.dailyPlayerAnalysisBudget;
      case 'RETRY_RESERVE':
        return budgets.dailyRetryReserve;
      default:
        return 0;
    }
  }

  private releaseMinuteSlot(timestampMs: number): void {
    const idx = this.minuteTimestamps.lastIndexOf(timestampMs);
    if (idx !== -1) {
      this.minuteTimestamps.splice(idx, 1);
    }
  }
}
