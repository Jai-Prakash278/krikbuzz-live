import { Module } from '@nestjs/common';
import { AI_PROVIDER } from './interfaces/ai-provider.interface';
import { ModerationService } from './moderation.service';
import { GeminiProvider } from './providers/gemini.provider';

@Module({
  providers: [
    GeminiProvider,
    {
      provide: AI_PROVIDER,
      useExisting: GeminiProvider,
    },
    ModerationService,
  ],
  exports: [AI_PROVIDER, GeminiProvider, ModerationService],
})
export class AiModule {}
