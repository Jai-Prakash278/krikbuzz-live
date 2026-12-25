import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Ball } from '../matches/entities/ball.entity';
import { Innings } from '../matches/entities/innings.entity';
import { Match } from '../matches/entities/match.entity';
import { MatchStatus } from '../matches/enums/match.enums';
import { BALLS_PER_OVER } from '../simulator/engine/cricket.types';
import {
  calculateCurrentRunRate,
  calculateRequiredRunRate,
  formatOvers,
} from '../simulator/engine/cricket.utils';

export interface BatterStat {
  playerId: string;
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
}

export interface BowlerStat {
  playerId: string;
  name: string;
  wickets: number;
  runsConceded: number;
  legalBalls: number;
  overs: string;
}

export interface RecentBallSummary {
  seq: number;
  overNumber: number;
  displayOver: number;
  deliveryInOver: number;
  outcome: string;
  batterName: string;
  bowlerName: string;
  totalRuns: number;
  isWicket: boolean;
  scoreAfter: number;
  wicketsAfter: number;
}

export interface OverRunsSummary {
  overNumber: number;
  displayOver: number;
  runs: number;
  wickets: number;
  legalBalls: number;
}

export interface MatchStatsSnapshot {
  matchId: string;
  cycleNumber: number;
  asOfSeq: number;
  status: MatchStatus;
  format: string;
  maxOvers: number;
  currentInningsNumber: number;
  teamAName: string;
  teamAShortName: string;
  teamBName: string;
  teamBShortName: string;
  battingTeamName: string;
  battingTeamShortName: string;
  bowlingTeamName: string;
  bowlingTeamShortName: string;
  score: number;
  wickets: number;
  extras: number;
  legalBalls: number;
  overs: string;
  currentRunRate: number;
  targetRuns: number | null;
  runsRemaining: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  resultSummary: string | null;
  firstInnings: {
    battingTeamShortName: string;
    totalRuns: number;
    wickets: number;
    overs: string;
    extras: number;
  } | null;
  fours: number;
  sixes: number;
  topBatter: BatterStat | null;
  batters: BatterStat[];
  topBowler: BowlerStat | null;
  bowlers: BowlerStat[];
  lastWicket: RecentBallSummary | null;
  recentBalls: RecentBallSummary[];
  overRuns: OverRunsSummary[];
}

/**
 * Computes authoritative match statistics strictly from persisted PostgreSQL state.
 * Uses integer legal_balls arithmetic for overs and run rates; never holds locks during AI calls.
 */
@Injectable()
export class MatchStatsService {
  constructor(
    @InjectRepository(Match)
    private readonly matchRepository: Repository<Match>,
    @InjectRepository(Innings)
    private readonly inningsRepository: Repository<Innings>,
    @InjectRepository(Ball)
    private readonly ballRepository: Repository<Ball>,
  ) {}

  async getSnapshot(matchId: string): Promise<MatchStatsSnapshot> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
      relations: { teamA: true, teamB: true },
    });

    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const cycleNumber = Number(match.currentCycle);
    const asOfSeq = Number(match.lastSeq);
    const maxLegalBalls = Number(match.maxOvers) * BALLS_PER_OVER;

    const inningsRows = await this.inningsRepository.find({
      where: { matchId, cycleNumber },
      order: { inningsNumber: 'ASC' },
    });

    const currentInningsNumber = Number(match.currentInningsNumber);
    const firstInningsEntity =
      inningsRows.find((i) => Number(i.inningsNumber) === 1) ?? null;
    const currentInnings =
      inningsRows.find((i) => Number(i.inningsNumber) === currentInningsNumber) ??
      firstInningsEntity;

    const isFirstInnings = currentInningsNumber === 1;
    const battingTeam = isFirstInnings ? match.teamA : match.teamB;
    const bowlingTeam = isFirstInnings ? match.teamB : match.teamA;

    const score = currentInnings ? Number(currentInnings.totalRuns) : 0;
    const wickets = currentInnings ? Number(currentInnings.wickets) : 0;
    const extras = currentInnings ? Number(currentInnings.extras) : 0;
    const legalBalls = currentInnings ? Number(currentInnings.legalBalls) : 0;
    const targetRuns =
      currentInnings && currentInnings.targetRuns !== null
        ? Number(currentInnings.targetRuns)
        : null;
    const runsRemaining =
      targetRuns !== null ? Math.max(0, targetRuns - score) : null;
    const ballsRemaining =
      targetRuns !== null ? Math.max(0, maxLegalBalls - legalBalls) : null;

    const [
      boundaryRow,
      batterRows,
      bowlerRows,
      overRows,
      lastWicketEntity,
      recentBallEntities,
    ] = await Promise.all([
      this.ballRepository
        .createQueryBuilder('ball')
        .select(`COUNT(*) FILTER (WHERE ball.outcome = 'FOUR')::int`, 'fours')
        .addSelect(`COUNT(*) FILTER (WHERE ball.outcome = 'SIX')::int`, 'sixes')
        .where('ball.match_id = :matchId', { matchId })
        .andWhere('ball.cycle_number = :cycleNumber', { cycleNumber })
        .andWhere('ball.innings_number = :inningsNumber', {
          inningsNumber: currentInningsNumber,
        })
        .getRawOne<{ fours: string | number; sixes: string | number }>(),

      this.ballRepository
        .createQueryBuilder('ball')
        .innerJoin('ball.batter', 'batter')
        .select('ball.batter_id', 'playerId')
        .addSelect('batter.name', 'name')
        .addSelect('SUM(ball.batter_runs)::int', 'runs')
        .addSelect(
          `COUNT(*) FILTER (WHERE ball.is_legal = true OR ball.outcome = 'NO_BALL')::int`,
          'ballsFaced',
        )
        .addSelect(`COUNT(*) FILTER (WHERE ball.outcome = 'FOUR')::int`, 'fours')
        .addSelect(`COUNT(*) FILTER (WHERE ball.outcome = 'SIX')::int`, 'sixes')
        .where('ball.match_id = :matchId', { matchId })
        .andWhere('ball.cycle_number = :cycleNumber', { cycleNumber })
        .andWhere('ball.innings_number = :inningsNumber', {
          inningsNumber: currentInningsNumber,
        })
        .groupBy('ball.batter_id')
        .addGroupBy('batter.name')
        .orderBy('runs', 'DESC')
        .addOrderBy('batter.name', 'ASC')
        .getRawMany<{
          playerId: string;
          name: string;
          runs: string | number;
          ballsFaced: string | number;
          fours: string | number;
          sixes: string | number;
        }>(),

      this.ballRepository
        .createQueryBuilder('ball')
        .innerJoin('ball.bowler', 'bowler')
        .select('ball.bowler_id', 'playerId')
        .addSelect('bowler.name', 'name')
        .addSelect(`COUNT(*) FILTER (WHERE ball.is_wicket = true)::int`, 'wickets')
        .addSelect('SUM(ball.total_runs)::int', 'runsConceded')
        .addSelect(`COUNT(*) FILTER (WHERE ball.is_legal = true)::int`, 'legalBalls')
        .where('ball.match_id = :matchId', { matchId })
        .andWhere('ball.cycle_number = :cycleNumber', { cycleNumber })
        .andWhere('ball.innings_number = :inningsNumber', {
          inningsNumber: currentInningsNumber,
        })
        .groupBy('ball.bowler_id')
        .addGroupBy('bowler.name')
        .orderBy('wickets', 'DESC')
        .addOrderBy('"runsConceded"', 'ASC')
        .addOrderBy('bowler.name', 'ASC')
        .getRawMany<{
          playerId: string;
          name: string;
          wickets: string | number;
          runsConceded: string | number;
          legalBalls: string | number;
        }>(),

      this.ballRepository
        .createQueryBuilder('ball')
        .select('ball.over_number', 'overNumber')
        .addSelect('SUM(ball.total_runs)::int', 'runs')
        .addSelect(`COUNT(*) FILTER (WHERE ball.is_wicket = true)::int`, 'wickets')
        .addSelect(`COUNT(*) FILTER (WHERE ball.is_legal = true)::int`, 'legalBalls')
        .where('ball.match_id = :matchId', { matchId })
        .andWhere('ball.cycle_number = :cycleNumber', { cycleNumber })
        .andWhere('ball.innings_number = :inningsNumber', {
          inningsNumber: currentInningsNumber,
        })
        .groupBy('ball.over_number')
        .orderBy('ball.over_number', 'ASC')
        .getRawMany<{
          overNumber: string | number;
          runs: string | number;
          wickets: string | number;
          legalBalls: string | number;
        }>(),

      this.ballRepository.findOne({
        where: {
          matchId,
          cycleNumber,
          inningsNumber: currentInningsNumber,
          isWicket: true,
        },
        relations: { batter: true, bowler: true },
        order: { seq: 'DESC' },
      }),

      this.ballRepository.find({
        where: {
          matchId,
          cycleNumber,
          inningsNumber: currentInningsNumber,
        },
        relations: { batter: true, bowler: true },
        order: { seq: 'DESC' },
        take: 6,
      }),
    ]);

    const batters: BatterStat[] = batterRows.map((row) => ({
      playerId: row.playerId,
      name: row.name,
      runs: Number(row.runs),
      ballsFaced: Number(row.ballsFaced),
      fours: Number(row.fours),
      sixes: Number(row.sixes),
    }));

    const bowlers: BowlerStat[] = bowlerRows.map((row) => {
      const lb = Number(row.legalBalls);
      return {
        playerId: row.playerId,
        name: row.name,
        wickets: Number(row.wickets),
        runsConceded: Number(row.runsConceded),
        legalBalls: lb,
        overs: formatOvers(lb),
      };
    });

    const overRuns: OverRunsSummary[] = overRows.map((row) => {
      const overNumber = Number(row.overNumber);
      return {
        overNumber,
        displayOver: overNumber + 1,
        runs: Number(row.runs),
        wickets: Number(row.wickets),
        legalBalls: Number(row.legalBalls),
      };
    });

    const toRecent = (b: Ball): RecentBallSummary => ({
      seq: Number(b.seq),
      overNumber: Number(b.overNumber),
      displayOver: Number(b.overNumber) + 1,
      deliveryInOver: Number(b.deliveryInOver),
      outcome: b.outcome,
      batterName: b.batter?.name ?? '',
      bowlerName: b.bowler?.name ?? '',
      totalRuns: Number(b.totalRuns),
      isWicket: b.isWicket,
      scoreAfter: Number(b.scoreAfter),
      wicketsAfter: Number(b.wicketsAfter),
    });

    return {
      matchId: match.id,
      cycleNumber,
      asOfSeq,
      status: match.status,
      format: match.format,
      maxOvers: Number(match.maxOvers),
      currentInningsNumber,
      teamAName: match.teamA.name,
      teamAShortName: match.teamA.shortName,
      teamBName: match.teamB.name,
      teamBShortName: match.teamB.shortName,
      battingTeamName: battingTeam.name,
      battingTeamShortName: battingTeam.shortName,
      bowlingTeamName: bowlingTeam.name,
      bowlingTeamShortName: bowlingTeam.shortName,
      score,
      wickets,
      extras,
      legalBalls,
      overs: formatOvers(legalBalls),
      currentRunRate: calculateCurrentRunRate(score, legalBalls),
      targetRuns,
      runsRemaining,
      ballsRemaining,
      requiredRunRate: calculateRequiredRunRate(
        targetRuns,
        score,
        legalBalls,
        maxLegalBalls,
      ),
      resultSummary: match.resultSummary,
      firstInnings: firstInningsEntity
        ? {
            battingTeamShortName: match.teamA.shortName,
            totalRuns: Number(firstInningsEntity.totalRuns),
            wickets: Number(firstInningsEntity.wickets),
            overs: formatOvers(Number(firstInningsEntity.legalBalls)),
            extras: Number(firstInningsEntity.extras),
          }
        : null,
      fours: Number(boundaryRow?.fours ?? 0),
      sixes: Number(boundaryRow?.sixes ?? 0),
      topBatter: batters[0] ?? null,
      batters,
      topBowler: bowlers[0] ?? null,
      bowlers,
      lastWicket: lastWicketEntity ? toRecent(lastWicketEntity) : null,
      recentBalls: recentBallEntities.map(toRecent),
      overRuns,
    };
  }
}
