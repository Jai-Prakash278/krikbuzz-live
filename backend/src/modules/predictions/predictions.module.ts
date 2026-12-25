import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { MatchesModule } from '../matches/matches.module';
import { Prediction } from './entities/prediction.entity';
import { LeaderboardController } from './leaderboard.controller';
import { LeaderboardService } from './leaderboard.service';
import { PredictionSettlementService } from './prediction-settlement.service';
import { PredictionsController } from './predictions.controller';
import { PredictionsService } from './predictions.service';

@Module({
  imports: [TypeOrmModule.forFeature([Prediction]), MatchesModule, AuthModule],
  controllers: [PredictionsController, LeaderboardController],
  providers: [PredictionsService, PredictionSettlementService, LeaderboardService],
  exports: [
    TypeOrmModule,
    PredictionsService,
    PredictionSettlementService,
    LeaderboardService,
  ],
})
export class PredictionsModule {}
