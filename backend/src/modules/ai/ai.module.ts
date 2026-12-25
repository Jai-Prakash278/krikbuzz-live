import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiQuotaService } from './ai-quota.service';
import { AiQuotaUsage } from './entities/ai-quota-usage.entity';
import { AI_PROVIDER } from './interfaces/ai-provider.interface';
import { ModerationService } from './moderation.service';
import { GeminiProvider } from './providers/gemini.provider';

@Module({
  imports: [TypeOrmModule.forFeature([AiQuotaUsage])],
  providers: [
    AiQuotaService,
    GeminiProvider,
    {
      provide: AI_PROVIDER,
      useExisting: GeminiProvider,
    },
    ModerationService,
  ],
  exports: [AI_PROVIDER, AiQuotaService, GeminiProvider, ModerationService],
})
export class AiModule {}
