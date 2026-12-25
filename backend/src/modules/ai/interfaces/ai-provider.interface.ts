export const AI_PROVIDER = Symbol('AI_PROVIDER');

export type AiErrorCategory =
  | 'UNCONFIGURED'
  | 'AUTH_ERROR'
  | 'QUOTA_EXCEEDED'
  | 'TIMEOUT'
  | 'PROVIDER_UNAVAILABLE'
  | 'INVALID_RESPONSE';

export class AiProviderError extends Error {
  constructor(
    public readonly category: AiErrorCategory,
    message: string,
    public readonly retryable: boolean = false,
  ) {
    super(message);
    this.name = 'AiProviderError';
  }
}

import type { AiPurpose } from '../ai-quota.service';

export interface GenerateTextRequest {
  purpose?: AiPurpose;
  systemInstruction: string;
  userContent: string;
  responseMimeType?: 'application/json' | 'text/plain';
  responseJsonSchema?: Record<string, unknown>;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
}

export interface GenerateTextResponse {
  text: string;
  provider: string;
  model: string;
  durationMs: number;
  /** True only when the provider unambiguously blocked input/output for safety. */
  blockedBySafety?: boolean;
}

export interface AiProvider {
  readonly providerName: string;
  isConfigured(): boolean;
  generateText(request: GenerateTextRequest): Promise<GenerateTextResponse>;
}
