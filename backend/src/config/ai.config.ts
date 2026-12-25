import { registerAs } from '@nestjs/config';

export interface AiConfig {
  geminiApiKey: string | undefined;
  geminiModel: string;
  requestTimeoutMs: number;
  maxConcurrentRequests: number;
  dailyTotalBudget: number;
  minuteTotalBudget: number;
  dailyCommentaryBudget: number;
  dailyChatModerationBudget: number;
  dailyMatchQaBudget: number;
  dailyRetryReserve: number;
  quotaCooldownMs: number;
  commentaryEnabled: boolean;
  commentaryBatchSize: number;
  commentaryMaxWaitMs: number;
  commentaryMaxPendingAgeMs: number;
  commentaryPollIntervalMs: number;
}

function parseBool(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined || raw === '') return defaultValue;
  return raw.toLowerCase() === 'true' || raw === '1';
}

export default registerAs('ai', (): AiConfig => {
  const isTest = process.env.NODE_ENV === 'test';
  const rawKey = process.env.GEMINI_API_KEY?.trim();
  const rawModel = process.env.GEMINI_MODEL?.trim();

  return {
    geminiApiKey: rawKey && rawKey.length > 0 ? rawKey : undefined,
    geminiModel: rawModel && rawModel.length > 0 ? rawModel : 'gemini-3.5-flash-lite',
    requestTimeoutMs: Number(process.env.GEMINI_REQUEST_TIMEOUT_MS ?? 8000),
    maxConcurrentRequests: Number(process.env.GEMINI_MAX_CONCURRENT_REQUESTS ?? 10),
    dailyTotalBudget: Number(process.env.AI_DAILY_TOTAL_BUDGET ?? 450),
    minuteTotalBudget: Number(process.env.AI_MINUTE_TOTAL_BUDGET ?? 12),
    dailyCommentaryBudget: Number(process.env.AI_DAILY_COMMENTARY_BUDGET ?? 225),
    dailyChatModerationBudget: Number(process.env.AI_DAILY_CHAT_MODERATION_BUDGET ?? 110),
    dailyMatchQaBudget: Number(process.env.AI_DAILY_MATCH_QA_BUDGET ?? 90),
    dailyRetryReserve: Number(process.env.AI_DAILY_RETRY_RESERVE ?? 25),
    quotaCooldownMs: Number(process.env.AI_QUOTA_COOLDOWN_MS ?? 60000),
    commentaryEnabled: parseBool(process.env.AI_COMMENTARY_ENABLED, !isTest),
    commentaryBatchSize: Number(process.env.AI_COMMENTARY_BATCH_SIZE ?? 12),
    commentaryMaxWaitMs: Number(process.env.AI_COMMENTARY_MAX_WAIT_MS ?? 30000),
    commentaryMaxPendingAgeMs: Number(process.env.AI_COMMENTARY_MAX_PENDING_AGE_MS ?? 120000),
    commentaryPollIntervalMs: Number(process.env.AI_COMMENTARY_POLL_INTERVAL_MS ?? 5000),
  };
});
