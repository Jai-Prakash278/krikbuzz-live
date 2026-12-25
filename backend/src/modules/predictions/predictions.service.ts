import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { Ball } from '../matches/entities/ball.entity';
import { Innings } from '../matches/entities/innings.entity';
import { Match } from '../matches/entities/match.entity';
import { BALLS_PER_OVER } from '../simulator/engine/cricket.types';
import { CreatePredictionDto } from './dto/create-prediction.dto';
import {
  MyPredictionsResponseDto,
  PredictionResponseDto,
  PredictionWindowResponseDto,
  toPredictionResponseDto,
} from './dto/prediction-response.dto';
import { Prediction } from './entities/prediction.entity';
import {
  ALLOWED_PREDICTION_BUCKETS,
  PredictionStatus,
} from './enums/prediction.enums';
import { calculatePredictionWindow } from './utils/prediction-eligibility';

const PG_UNIQUE_VIOLATION_CODE = '23505';

function isUniqueViolationError(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) {
    return false;
  }
  const driverError = error.driverError as { code?: unknown } | undefined;
  return driverError?.code === PG_UNIQUE_VIOLATION_CODE;
}

@Injectable()
export class PredictionsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Match)
    private readonly matchRepository: Repository<Match>,
    @InjectRepository(Innings)
    private readonly inningsRepository: Repository<Innings>,
    @InjectRepository(Ball)
    private readonly ballRepository: Repository<Ball>,
    @InjectRepository(Prediction)
    private readonly predictionRepository: Repository<Prediction>,
  ) {}

  async submitPrediction(
    userId: string,
    matchId: string,
    dto: CreatePredictionDto,
  ): Promise<PredictionResponseDto> {
    return this.dataSource.transaction(async (manager) => {
      // 1. Acquire the SAME pessimistic write lock on `matches` as DeliveryProcessorService
      const lockedMatch = await manager
        .getRepository(Match)
        .createQueryBuilder('match')
        .setLock('pessimistic_write')
        .where('match.id = :matchId', { matchId })
        .getOne();

      if (!lockedMatch) {
        throw new NotFoundException(`Match '${matchId}' not found`);
      }

      const currentCycle = Number(lockedMatch.currentCycle);

      // 2. Reject stale submissions if caller passed optional expected cycleNumber
      if (dto.cycleNumber !== undefined && dto.cycleNumber !== currentCycle) {
        throw new ConflictException(
          `Match cycle has changed (expected ${dto.cycleNumber}, current ${currentCycle})`,
        );
      }

      // 3. Load current innings and count ALL deliveries (including illegal!) in current over
      const currentInnings = await manager.getRepository(Innings).findOneByOrFail({
        matchId: lockedMatch.id,
        cycleNumber: currentCycle,
        inningsNumber: lockedMatch.currentInningsNumber,
      });

      const currentOverNumber = Math.floor(
        Number(currentInnings.legalBalls) / BALLS_PER_OVER,
      );
      const deliveriesInCurrentOver = await manager.getRepository(Ball).count({
        where: {
          inningsId: currentInnings.id,
          overNumber: currentOverNumber,
        },
      });

      const window = calculatePredictionWindow({
        matchId: lockedMatch.id,
        matchStatus: lockedMatch.status,
        cycleNumber: currentCycle,
        maxOvers: Number(lockedMatch.maxOvers),
        inningsNumber: Number(currentInnings.inningsNumber),
        inningsStatus: currentInnings.status,
        legalBalls: Number(currentInnings.legalBalls),
        deliveriesInCurrentOver,
      });

      if (!window.isOpen || window.innings === null || window.over === null) {
        throw new ConflictException('Prediction window is currently closed');
      }

      if (dto.innings !== window.innings || dto.over !== window.over) {
        throw new ConflictException(
          `Only innings ${window.innings}, over ${window.over} is currently eligible for predictions`,
        );
      }

      // 4. Insert prediction (UNIQUE constraint is final concurrency guard for duplicates)
      const predRepo = manager.getRepository(Prediction);
      const entity = predRepo.create({
        userId,
        matchId: lockedMatch.id,
        cycleNumber: currentCycle,
        inningsNumber: dto.innings,
        overNumber: dto.over,
        bucket: dto.bucket,
        status: PredictionStatus.PENDING,
        actualRuns: null,
        actualBucket: null,
        points: null,
        settledAt: null,
      });

      try {
        const saved = await predRepo.save(entity);
        return toPredictionResponseDto(saved);
      } catch (error: unknown) {
        if (isUniqueViolationError(error)) {
          throw new ConflictException(
            'You have already submitted a prediction for this over',
          );
        }
        throw error;
      }
    });
  }

  async getPredictionWindow(matchId: string): Promise<PredictionWindowResponseDto> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
    });
    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const currentInnings = await this.inningsRepository.findOneByOrFail({
      matchId: match.id,
      cycleNumber: match.currentCycle,
      inningsNumber: match.currentInningsNumber,
    });

    const currentOverNumber = Math.floor(
      Number(currentInnings.legalBalls) / BALLS_PER_OVER,
    );
    const deliveriesInCurrentOver = await this.ballRepository.count({
      where: {
        inningsId: currentInnings.id,
        overNumber: currentOverNumber,
      },
    });

    const window = calculatePredictionWindow({
      matchId: match.id,
      matchStatus: match.status,
      cycleNumber: Number(match.currentCycle),
      maxOvers: Number(match.maxOvers),
      inningsNumber: Number(currentInnings.inningsNumber),
      inningsStatus: currentInnings.status,
      legalBalls: Number(currentInnings.legalBalls),
      deliveriesInCurrentOver,
    });

    return {
      ...window,
      allowedBuckets: [...ALLOWED_PREDICTION_BUCKETS],
    };
  }

  async getMyPredictions(
    userId: string,
    matchId: string,
    cycleNumber?: number,
  ): Promise<MyPredictionsResponseDto> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
      select: { id: true, currentCycle: true },
    });
    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const targetCycle = cycleNumber ?? Number(match.currentCycle);
    const predictions = await this.predictionRepository.find({
      where: {
        userId,
        matchId,
        cycleNumber: targetCycle,
      },
      order: {
        inningsNumber: 'ASC',
        overNumber: 'ASC',
      },
    });

    return {
      matchId,
      cycleNumber: targetCycle,
      predictions: predictions.map(toPredictionResponseDto),
    };
  }
}
