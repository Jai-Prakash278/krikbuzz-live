import { registerAs } from '@nestjs/config';

export interface AiConfig {
  geminiApiKey: string | undefined;
  geminiModel: string;
  requestTimeoutMs: number;
  maxConcurrentRequests: number;
}

export default registerAs('ai', (): AiConfig => {
  const rawKey = process.env.GEMINI_API_KEY?.trim();
  const rawModel = process.env.GEMINI_MODEL?.trim();

  return {
    geminiApiKey: rawKey && rawKey.length > 0 ? rawKey : undefined,
    geminiModel: rawModel && rawModel.length > 0 ? rawModel : 'gemini-3.5-flash-lite',
    requestTimeoutMs: Number(process.env.GEMINI_REQUEST_TIMEOUT_MS ?? 8000),
    maxConcurrentRequests: Number(process.env.GEMINI_MAX_CONCURRENT_REQUESTS ?? 10),
  };
});
