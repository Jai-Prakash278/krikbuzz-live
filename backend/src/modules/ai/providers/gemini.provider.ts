import { GoogleGenAI } from '@google/genai';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiConfig } from '../../../config/ai.config';
import { AiPurpose, AiQuotaService } from '../ai-quota.service';
import {
  AiProvider,
  AiProviderError,
  GenerateTextRequest,
  GenerateTextResponse,
} from '../interfaces/ai-provider.interface';

const MAX_TRANSIENT_RETRIES = 1;
const RETRY_DELAY_MS = 250;

@Injectable()
export class GeminiProvider implements AiProvider {
  readonly providerName = 'gemini';
  private readonly logger = new Logger(GeminiProvider.name);
  private readonly apiKey: string | undefined;
  private readonly model: string;
  private readonly defaultTimeoutMs: number;
  private readonly maxConcurrentRequests: number;
  private readonly client: GoogleGenAI | null;
  private inFlightCount = 0;

  constructor(
    configService: ConfigService,
    private readonly quotaService: AiQuotaService,
  ) {
    const aiConfig = configService.getOrThrow<AiConfig>('ai');
    this.apiKey = aiConfig.geminiApiKey;
    this.model = aiConfig.geminiModel;
    this.defaultTimeoutMs = aiConfig.requestTimeoutMs;
    this.maxConcurrentRequests = aiConfig.maxConcurrentRequests;
    this.client = this.apiKey ? new GoogleGenAI({ apiKey: this.apiKey }) : null;
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  async generateText(request: GenerateTextRequest): Promise<GenerateTextResponse> {
    if (!this.client) {
      throw new AiProviderError('UNCONFIGURED', 'Gemini API key is not configured');
    }

    if (this.inFlightCount >= this.maxConcurrentRequests) {
      throw new AiProviderError(
        'PROVIDER_UNAVAILABLE',
        'AI provider concurrency limit reached',
        false,
      );
    }

    const purpose: AiPurpose = request.purpose ?? 'MATCH_QA';

    this.inFlightCount += 1;
    try {
      let attempt = 0;
      while (true) {
        const isRetry = attempt > 0;
        const reservation = await this.quotaService.tryReserve(purpose, isRetry);
        if (!reservation.allowed) {
          throw new AiProviderError(
            'QUOTA_EXCEEDED',
            `AI quota unavailable (${reservation.reason ?? 'LIMIT'})`,
            false,
          );
        }

        try {
          return await this.executeOnce(request);
        } catch (error: unknown) {
          const normalized = this.normalizeError(error);
          if (normalized.category === 'QUOTA_EXCEEDED') {
            this.quotaService.triggerCooldown();
          }
          if (normalized.retryable && attempt < MAX_TRANSIENT_RETRIES) {
            attempt += 1;
            await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
            continue;
          }
          throw normalized;
        }
      }
    } finally {
      this.inFlightCount -= 1;
    }
  }

  private async executeOnce(request: GenerateTextRequest): Promise<GenerateTextResponse> {
    if (!this.client) {
      throw new AiProviderError('UNCONFIGURED', 'Gemini API key is not configured');
    }

    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;
    const abortController = new AbortController();
    const startedAt = Date.now();
    let timeoutHandle: NodeJS.Timeout | null = null;

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        abortController.abort();
        reject(new AiProviderError('TIMEOUT', `AI request timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    try {
      const apiCall = this.client.models.generateContent({
        model: this.model,
        contents: [
          {
            role: 'user',
            parts: [{ text: request.userContent }],
          },
        ],
        config: {
          systemInstruction: request.systemInstruction,
          responseMimeType: request.responseMimeType,
          responseSchema: request.responseJsonSchema,
          temperature: request.temperature ?? 0,
          maxOutputTokens: request.maxOutputTokens ?? 128,
          abortSignal: abortController.signal,
        },
      });

      const response = await Promise.race([apiCall, timeoutPromise]);
      const durationMs = Date.now() - startedAt;

      const safetyBlockReasons = new Set<string>(['SAFETY', 'BLOCKLIST', 'PROHIBITED_CONTENT']);
      const blockReason = response.promptFeedback?.blockReason;
      const finishReason = response.candidates?.[0]?.finishReason;
      const blockedBySafety =
        (blockReason !== undefined && safetyBlockReasons.has(String(blockReason))) ||
        (finishReason !== undefined && safetyBlockReasons.has(String(finishReason)));

      const text = blockedBySafety ? '' : (response.text ?? '');

      this.logger.debug(
        `Gemini call completed (model=${this.model}, durationMs=${durationMs}, blockedBySafety=${blockedBySafety})`,
      );

      return {
        text,
        provider: this.providerName,
        model: this.model,
        durationMs,
        blockedBySafety,
      };
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
  }

  private normalizeError(error: unknown): AiProviderError {
    if (error instanceof AiProviderError) {
      return error;
    }

    const err = error as { status?: number; name?: string; message?: string } | undefined;
    const message = err?.message ?? '';
    const status = err?.status;

    if (err?.name === 'AbortError' || /abort|timeout/i.test(message)) {
      return new AiProviderError('TIMEOUT', 'AI request timed out', false);
    }

    if (status === 401 || status === 403 || /api[_ ]?key|unauthorized|permission/i.test(message)) {
      this.logger.warn(`Gemini authentication failure (model=${this.model}, status=${status ?? 'n/a'})`);
      return new AiProviderError('AUTH_ERROR', 'AI provider authentication failed', false);
    }

    if (status === 429 || /quota|rate[_ ]?limit|resource_exhausted/i.test(message)) {
      this.logger.warn(`Gemini quota/rate limit hit (model=${this.model}, status=${status ?? 'n/a'})`);
      return new AiProviderError('QUOTA_EXCEEDED', 'AI provider quota exceeded', false);
    }

    if (status === 404) {
      this.logger.warn(`Gemini model not found/unavailable (model=${this.model}, status=404)`);
      return new AiProviderError(
        'PROVIDER_UNAVAILABLE',
        'Configured AI model is unavailable',
        false,
      );
    }

    this.logger.warn(`Gemini provider unavailable (model=${this.model}, status=${status ?? 'n/a'})`);
    return new AiProviderError(
      'PROVIDER_UNAVAILABLE',
      'AI provider is temporarily unavailable',
      true,
    );
  }
}
