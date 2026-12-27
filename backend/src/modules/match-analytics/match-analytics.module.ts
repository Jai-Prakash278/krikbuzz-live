import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiModule } from '../ai/ai.module';
import { Ball } from '../matches/entities/ball.entity';
import { Innings } from '../matches/entities/innings.entity';
import { Match } from '../matches/entities/match.entity';
import { MatchesModule } from '../matches/matches.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { SimulatorModule } from '../simulator/simulator.module';
import { InningsSummary } from './entities/innings-summary.entity';
import { InningsSummaryRateLimitService } from './innings-summary-rate-limit.service';
import { InningsSummaryService } from './innings-summary.service';
import { InningsSummaryWorkerService } from './innings-summary-worker.service';
import { MatchAnalyticsController } from './match-analytics.controller';
import { MatchAnalyticsService } from './match-analytics.service';
import { PlayerAnalysisCacheService } from './player-analysis-cache.service';
import { PlayerAnalysisController } from './player-analysis.controller';
import { PlayerAnalysisRateLimitService } from './player-analysis-rate-limit.service';
import { PlayerAnalysisService } from './player-analysis.service';
import { WormChartController } from './worm-chart.controller';
import { WormChartService } from './worm-chart.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Match, Innings, Ball, InningsSummary]),
    MatchesModule,
    SimulatorModule,
    AiModule,
    RealtimeModule,
  ],
  controllers: [
    MatchAnalyticsController,
    PlayerAnalysisController,
    WormChartController,
  ],
  providers: [
    MatchAnalyticsService,
    InningsSummaryService,
    InningsSummaryRateLimitService,
    InningsSummaryWorkerService,
    PlayerAnalysisCacheService,
    PlayerAnalysisRateLimitService,
    PlayerAnalysisService,
    WormChartService,
  ],
  exports: [
    MatchAnalyticsService,
    InningsSummaryService,
    PlayerAnalysisService,
    WormChartService,
  ],
})
export class MatchAnalyticsModule {}
