import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { And, LessThanOrEqual, MoreThan, Repository } from 'typeorm';
import {
  calculateCurrentRunRate,
  calculateRequiredRunRate,
  formatOvers,
} from '../simulator/engine/cricket.utils';
import { BALLS_PER_OVER } from '../simulator/engine/cricket.types';
import { BallDto, BallsListResponseDto } from './dto/ball-response.dto';
import { MatchesListResponseDto, MatchSummaryDto } from './dto/match-response.dto';
import { Ball } from './entities/ball.entity';
import { Innings } from './entities/innings.entity';
import { Match } from './entities/match.entity';

export function toBallDto(ball: Ball): BallDto {
  return {
    id: ball.id,
    matchId: ball.matchId,
    cycleNumber: Number(ball.cycleNumber),
    inningsNumber: Number(ball.inningsNumber),
    seq: Number(ball.seq),
    overNumber: Number(ball.overNumber),
    deliveryInOver: Number(ball.deliveryInOver),
    overs: formatOvers(Number(ball.legalBallsAfter)),
    batterId: ball.batterId,
    batterName: ball.batter?.name ?? '',
    bowlerId: ball.bowlerId,
    bowlerName: ball.bowler?.name ?? '',
    outcome: ball.outcome,
    batterRuns: Number(ball.batterRuns),
    extraRuns: Number(ball.extraRuns),
    totalRuns: Number(ball.totalRuns),
    isLegal: ball.isLegal,
    isWicket: ball.isWicket,
    scoreAfter: Number(ball.scoreAfter),
    wicketsAfter: Number(ball.wicketsAfter),
    legalBallsAfter: Number(ball.legalBallsAfter),
    commentary: ball.commentary ?? '',
    commentarySource: ball.commentarySource,
    commentaryStatus: ball.commentaryStatus,
    commentaryModel: ball.commentaryModel ?? null,
    commentaryUpdatedAt: ball.commentaryUpdatedAt
      ? ball.commentaryUpdatedAt.toISOString()
      : null,
    createdAt: ball.createdAt.toISOString(),
  };
}

export function buildMatchSummaryDto(match: Match, currentInnings: Innings | null): MatchSummaryDto {
  const maxLegalBalls = match.maxOvers * BALLS_PER_OVER;
  const totalRuns = currentInnings ? Number(currentInnings.totalRuns) : 0;
  const wickets = currentInnings ? Number(currentInnings.wickets) : 0;
  const extras = currentInnings ? Number(currentInnings.extras) : 0;
  const legalBalls = currentInnings ? Number(currentInnings.legalBalls) : 0;
  const targetRuns =
    currentInnings && currentInnings.targetRuns !== null
      ? Number(currentInnings.targetRuns)
      : null;

  const isFirstInnings = Number(match.currentInningsNumber) === 1;
  const battingTeam = isFirstInnings ? match.teamA : match.teamB;
  const bowlingTeam = isFirstInnings ? match.teamB : match.teamA;

  return {
    id: match.id,
    teamA: {
      id: match.teamA.id,
      name: match.teamA.name,
      shortName: match.teamA.shortName,
    },
    teamB: {
      id: match.teamB.id,
      name: match.teamB.name,
      shortName: match.teamB.shortName,
    },
    format: match.format,
    status: match.status,
    currentCycle: Number(match.currentCycle),
    currentInningsNumber: Number(match.currentInningsNumber),
    maxOvers: Number(match.maxOvers),
    battingTeamShortName: battingTeam.shortName,
    bowlingTeamShortName: bowlingTeam.shortName,
    score: totalRuns,
    wickets,
    extras,
    legalBalls,
    overs: formatOvers(legalBalls),
    currentRunRate: calculateCurrentRunRate(totalRuns, legalBalls),
    targetRuns,
    requiredRunRate: calculateRequiredRunRate(targetRuns, totalRuns, legalBalls, maxLegalBalls),
    latestSeq: Number(match.lastSeq),
    resultSummary: match.resultSummary,
    winnerTeamId: match.winnerTeamId,
  };
}

@Injectable()
export class MatchesService {
  constructor(
    @InjectRepository(Match)
    private readonly matchRepository: Repository<Match>,
    @InjectRepository(Innings)
    private readonly inningsRepository: Repository<Innings>,
    @InjectRepository(Ball)
    private readonly ballRepository: Repository<Ball>,
  ) {}

  async listMatches(): Promise<MatchesListResponseDto> {
    const matches = await this.matchRepository.find({
      relations: { teamA: true, teamB: true },
      order: { createdAt: 'ASC' },
    });

    const summaries: MatchSummaryDto[] = [];
    for (const match of matches) {
      const currentInnings = await this.inningsRepository.findOne({
        where: {
          matchId: match.id,
          cycleNumber: match.currentCycle,
          inningsNumber: match.currentInningsNumber,
        },
      });
      summaries.push(buildMatchSummaryDto(match, currentInnings));
    }

    return { matches: summaries };
  }

  async getMatchById(matchId: string): Promise<MatchSummaryDto> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
      relations: { teamA: true, teamB: true },
    });

    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const currentInnings = await this.inningsRepository.findOne({
      where: {
        matchId: match.id,
        cycleNumber: match.currentCycle,
        inningsNumber: match.currentInningsNumber,
      },
    });

    return buildMatchSummaryDto(match, currentInnings);
  }

  async getBallsSince(
    matchId: string,
    since: number,
    cycleNumber?: number,
  ): Promise<BallsListResponseDto> {
    const exists = await this.matchRepository.exists({ where: { id: matchId } });
    if (!exists) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    // Never silently truncate or limit replay response; include all cycles unless explicitly filtered
    const balls = await this.ballRepository.find({
      where:
        cycleNumber !== undefined
          ? { matchId, cycleNumber, seq: MoreThan(since) }
          : { matchId, seq: MoreThan(since) },
      relations: { batter: true, bowler: true },
      order: { seq: 'ASC' },
    });

    return {
      balls: balls.map(toBallDto),
    };
  }

  async getMatchLastSeq(matchId: string): Promise<number | null> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
      select: { id: true, lastSeq: true },
    });
    if (!match) {
      return null;
    }
    return Number(match.lastSeq);
  }

  async getBallsInRange(
    matchId: string,
    afterSeq: number,
    upToSeq: number,
    limit: number,
  ): Promise<BallDto[]> {
    if (afterSeq >= upToSeq) {
      return [];
    }

    const balls = await this.ballRepository.find({
      where: {
        matchId,
        seq: And(MoreThan(afterSeq), LessThanOrEqual(upToSeq)),
      },
      relations: { batter: true, bowler: true },
      order: { seq: 'ASC' },
      take: limit,
    });

    return balls.map(toBallDto);
  }
}
