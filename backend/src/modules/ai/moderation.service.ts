import { Inject, Injectable, Logger } from '@nestjs/common';
import { AI_PROVIDER, AiProvider } from './interfaces/ai-provider.interface';
import {
  MODERATION_PROMPT_VERSION,
  MODERATION_RESPONSE_SCHEMA,
  MODERATION_SYSTEM_INSTRUCTION,
} from './prompts/moderation.prompt';
import {
  ModerationDecision,
  parseModerationResponse,
} from './types/moderation.types';

@Injectable()
export class ModerationService {
  private readonly logger = new Logger(ModerationService.name);

  constructor(
    @Inject(AI_PROVIDER)
    private readonly aiProvider: AiProvider,
  ) {}

  async moderateMessage(text: string): Promise<ModerationDecision> {
    // Pass user message strictly as untrusted data, never concatenated into system instructions
    const untrustedPayload = JSON.stringify({ message: text });

    const response = await this.aiProvider.generateText({
      purpose: 'CHAT_MODERATION',
      systemInstruction: MODERATION_SYSTEM_INSTRUCTION,
      userContent: untrustedPayload,
      responseMimeType: 'application/json',
      responseJsonSchema: MODERATION_RESPONSE_SCHEMA,
      temperature: 0,
      maxOutputTokens: 64,
    });

    if (response.blockedBySafety) {
      this.logger.log(
        `Moderation blocked by provider safety filter (prompt=${MODERATION_PROMPT_VERSION}, provider=${response.provider}, model=${response.model}, durationMs=${response.durationMs}, allowed=false, category=PROVIDER_SAFETY_BLOCK)`,
      );
      return {
        allowed: false,
        category: 'PROVIDER_SAFETY_BLOCK',
        provider: response.provider,
        model: response.model,
        durationMs: response.durationMs,
      };
    }

    const parsed = parseModerationResponse(response.text);

    // Log only safe operational metadata (never API keys, user PII, or full chat content)
    this.logger.log(
      `Moderation completed (prompt=${MODERATION_PROMPT_VERSION}, provider=${response.provider}, model=${response.model}, durationMs=${response.durationMs}, allowed=${parsed.allowed}, category=${parsed.category})`,
    );

    return {
      allowed: parsed.allowed,
      category: parsed.category,
      provider: response.provider,
      model: response.model,
      durationMs: response.durationMs,
    };
  }
}
