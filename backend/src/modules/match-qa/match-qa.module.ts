import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { MatchesModule } from '../matches/matches.module';
import { MatchQaController } from './match-qa.controller';
import { MatchQaRateLimitService } from './match-qa-rate-limit.service';
import { MatchQaService } from './match-qa.service';
import { MatchStatsService } from './match-stats.service';

@Module({
  imports: [MatchesModule, AiModule],
  controllers: [MatchQaController],
  providers: [MatchStatsService, MatchQaRateLimitService, MatchQaService],
  exports: [MatchStatsService, MatchQaService],
})
export class MatchQaModule {}
