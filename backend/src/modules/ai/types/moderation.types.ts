import { AiProviderError } from '../interfaces/ai-provider.interface';

export const MODERATION_CATEGORIES = [
  'SAFE',
  'HARASSMENT',
  'ABUSE',
  'HATE_SPEECH',
  'THREAT',
  'SEXUAL_CONTENT',
  'SPAM',
  'PROVIDER_SAFETY_BLOCK',
] as const;

export type ModerationCategory = (typeof MODERATION_CATEGORIES)[number];

const CATEGORY_SET = new Set<string>(
  MODERATION_CATEGORIES.filter((c) => c !== 'PROVIDER_SAFETY_BLOCK'),
);

export interface ModerationDecision {
  allowed: boolean;
  category: ModerationCategory;
  provider: string;
  model: string;
  durationMs: number;
}

/**
 * Strictly validates structured moderation JSON returned by the AI model.
 * Any missing field, wrong type, unknown category, or contradictory result
 * is treated as an INVALID_RESPONSE error (fail-closed, never silently approved).
 */
export function parseModerationResponse(rawText: string): {
  allowed: boolean;
  category: ModerationCategory;
} {
  if (!rawText || typeof rawText !== 'string') {
    throw new AiProviderError('INVALID_RESPONSE', 'Empty moderation response');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText.trim());
  } catch {
    throw new AiProviderError('INVALID_RESPONSE', 'Moderation response is not valid JSON');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new AiProviderError('INVALID_RESPONSE', 'Moderation response must be a JSON object');
  }

  const obj = parsed as Record<string, unknown>;
  if (typeof obj.allowed !== 'boolean') {
    throw new AiProviderError('INVALID_RESPONSE', 'Moderation "allowed" field must be a boolean');
  }

  if (typeof obj.category !== 'string' || !CATEGORY_SET.has(obj.category)) {
    throw new AiProviderError('INVALID_RESPONSE', 'Moderation "category" is missing or unknown');
  }

  const category = obj.category as ModerationCategory;

  // Guard against contradictory outputs
  if (obj.allowed && category !== 'SAFE') {
    throw new AiProviderError(
      'INVALID_RESPONSE',
      'Contradictory moderation result: allowed=true with non-SAFE category',
    );
  }
  if (!obj.allowed && category === 'SAFE') {
    throw new AiProviderError(
      'INVALID_RESPONSE',
      'Contradictory moderation result: allowed=false with SAFE category',
    );
  }

  return { allowed: obj.allowed, category };
}
