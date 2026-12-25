import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Ball } from '../matches/entities/ball.entity';
import { Prediction } from './entities/prediction.entity';
import {
  ALLOWED_PREDICTION_BUCKETS,
  PredictionBucket,
  PredictionStatus,
} from './enums/prediction.enums';
import { calculatePredictionPoints, runsToBucket } from './utils/prediction-scoring';

export interface SettleOverInput {
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  overNumber: number;
}

export interface SettlementResult {
  settledCount: number;
  actualRuns: number;
  actualBucket: PredictionBucket;
}

/**
 * Transactional prediction settlement service.
 * Always executes inside the caller's existing EntityManager / match-row lock
 * so delivery persistence, innings updates, and prediction settlement commit atomically.
 */
@Injectable()
export class PredictionSettlementService {
  async settleCompletedOver(
    manager: EntityManager,
    input: SettleOverInput,
  ): Promise<SettlementResult> {
    const aggRow = await manager
      .getRepository(Ball)
      .createQueryBuilder('ball')
      .select('COALESCE(SUM(ball.total_runs), 0)::int', 'totalRuns')
      .where('ball.match_id = :matchId', { matchId: input.matchId })
      .andWhere('ball.cycle_number = :cycleNumber', { cycleNumber: input.cycleNumber })
      .andWhere('ball.innings_number = :inningsNumber', { inningsNumber: input.inningsNumber })
      .andWhere('ball.over_number = :overNumber', { overNumber: input.overNumber })
      .getRawOne<{ totalRuns: string | number }>();

    const actualRuns = Number(aggRow?.totalRuns ?? 0);
    const actualBucket = runsToBucket(actualRuns);
    const settledAt = new Date();
    let settledCount = 0;

    // Settle all PENDING predictions in at most 3 set-based SQL UPDATE statements (zero N+1)
    for (const predictedBucket of ALLOWED_PREDICTION_BUCKETS) {
      const points = calculatePredictionPoints(predictedBucket, actualBucket);
      const updateResult = await manager
        .createQueryBuilder()
        .update(Prediction)
        .set({
          status: PredictionStatus.SETTLED,
          actualRuns,
          actualBucket,
          points,
          settledAt,
        })
        .where('match_id = :matchId', { matchId: input.matchId })
        .andWhere('cycle_number = :cycleNumber', { cycleNumber: input.cycleNumber })
        .andWhere('innings_number = :inningsNumber', { inningsNumber: input.inningsNumber })
        .andWhere('over_number = :overNumber', { overNumber: input.overNumber })
        .andWhere('bucket = :bucket', { bucket: predictedBucket })
        .andWhere('status = :pendingStatus', { pendingStatus: PredictionStatus.PENDING })
        .execute();

      settledCount += updateResult.affected ?? 0;
    }

    return { settledCount, actualRuns, actualBucket };
  }

  async cancelPendingForCompletedInnings(
    manager: EntityManager,
    matchId: string,
    cycleNumber: number,
    inningsNumber: number,
  ): Promise<number> {
    const updateResult = await manager
      .createQueryBuilder()
      .update(Prediction)
      .set({
        status: PredictionStatus.CANCELLED,
        actualRuns: null,
        actualBucket: null,
        points: null,
        settledAt: new Date(),
      })
      .where('match_id = :matchId', { matchId })
      .andWhere('cycle_number = :cycleNumber', { cycleNumber })
      .andWhere('innings_number = :inningsNumber', { inningsNumber })
      .andWhere('status = :pendingStatus', { pendingStatus: PredictionStatus.PENDING })
      .execute();

    return updateResult.affected ?? 0;
  }
}
