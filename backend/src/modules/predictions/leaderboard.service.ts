import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Match } from '../matches/entities/match.entity';
import {
  LeaderboardEntryDto,
  LeaderboardResponseDto,
} from './dto/leaderboard-response.dto';
import { Prediction } from './entities/prediction.entity';
import { PredictionStatus } from './enums/prediction.enums';

interface RawLeaderboardRow {
  userId: string;
  name: string;
  points: string | number;
  totalPredictions: string | number;
  correctPredictions: string | number;
  adjacentPredictions: string | number;
  incorrectPredictions: string | number;
}

@Injectable()
export class LeaderboardService {
  constructor(
    @InjectRepository(Prediction)
    private readonly predictionRepository: Repository<Prediction>,
    @InjectRepository(Match)
    private readonly matchRepository: Repository<Match>,
  ) {}

  async getLeaderboard(
    matchId: string,
    cycleNumber?: number,
  ): Promise<LeaderboardResponseDto> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
      select: { id: true, currentCycle: true },
    });

    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const targetCycle = cycleNumber ?? Number(match.currentCycle);
    return this.queryCycleLeaderboard(matchId, targetCycle);
  }

  async queryCycleLeaderboard(
    matchId: string,
    cycleNumber: number,
  ): Promise<LeaderboardResponseDto> {
    const rows = await this.predictionRepository
      .createQueryBuilder('p')
      .innerJoin('p.user', 'u')
      .select('p.user_id', 'userId')
      .addSelect('u.name', 'name')
      .addSelect('COALESCE(SUM(p.points), 0)::int', 'points')
      .addSelect('COUNT(*)::int', 'totalPredictions')
      .addSelect('COUNT(*) FILTER (WHERE p.points = 10)::int', 'correctPredictions')
      .addSelect('COUNT(*) FILTER (WHERE p.points = 3)::int', 'adjacentPredictions')
      .addSelect('COUNT(*) FILTER (WHERE p.points = 0)::int', 'incorrectPredictions')
      .where('p.match_id = :matchId', { matchId })
      .andWhere('p.cycle_number = :cycleNumber', { cycleNumber })
      .andWhere('p.status = :settled', { settled: PredictionStatus.SETTLED })
      .groupBy('p.user_id')
      .addGroupBy('u.name')
      .orderBy('points', 'DESC')
      .addOrderBy('"correctPredictions"', 'DESC')
      .addOrderBy('u.name', 'ASC')
      .addOrderBy('p.user_id', 'ASC')
      .getRawMany<RawLeaderboardRow>();

    const leaderboard: LeaderboardEntryDto[] = rows.map((row, idx) => ({
      rank: idx + 1,
      userId: row.userId,
      name: row.name,
      points: Number(row.points),
      totalPredictions: Number(row.totalPredictions),
      correctPredictions: Number(row.correctPredictions),
      adjacentPredictions: Number(row.adjacentPredictions),
      incorrectPredictions: Number(row.incorrectPredictions),
    }));

    return {
      matchId,
      cycleNumber,
      leaderboard,
    };
  }
}
