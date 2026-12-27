import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Ball } from '../matches/entities/ball.entity';
import { Innings } from '../matches/entities/innings.entity';
import { Match } from '../matches/entities/match.entity';
import { DeliveryOutcome, InningsStatus } from '../matches/enums/match.enums';
import { BALLS_PER_OVER, MAX_WICKETS } from '../simulator/engine/cricket.types';
import { calculateCurrentRunRate, formatOvers } from '../simulator/engine/cricket.utils';
import {
  InningsBatterSnapshot,
  InningsBowlerSnapshot,
  InningsCompletionReason,
  InningsOverSnapshot,
  InningsPhaseSnapshot,
  InningsStatsSnapshot,
  InningsWicketSnapshot,
} from './entities/innings-summary.entity';

export interface PureBallFact {
  seq: number;
  overNumber: number;
  batterId: string;
  batterName: string;
  bowlerId: string;
  bowlerName: string;
  outcome: DeliveryOutcome;
  batterRuns: number;
  extraRuns: number;
  totalRuns: number;
  isLegal: boolean;
  isWicket: boolean;
  scoreAfter: number;
  wicketsAfter: number;
  legalBallsAfter: number;
}

export interface AggregateInningsInput {
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  maxOvers: number;
  battingTeamId: string;
  battingTeamName: string;
  battingTeamShortName: string;
  bowlingTeamId: string;
  bowlingTeamName: string;
  bowlingTeamShortName: string;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  totalExtras: number;
  targetRuns: number | null;
  firstInningsTotalRuns: number | null;
  balls: readonly PureBallFact[];
}

function calculateStrikeRate(runs: number, ballsFaced: number): number {
  if (ballsFaced <= 0) return 0;
  return Number(((runs * 100) / ballsFaced).toFixed(1));
}

function calculateEconomy(runsConceded: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runsConceded * BALLS_PER_OVER) / legalBalls).toFixed(2));
}

export function determineCompletionReason(
  inningsNumber: number,
  totalRuns: number,
  wickets: number,
  legalBalls: number,
  maxOvers: number,
  targetRuns: number | null,
): InningsCompletionReason {
  if (inningsNumber === 2 && targetRuns !== null && totalRuns >= targetRuns) {
    return 'TARGET_REACHED';
  }
  if (wickets >= MAX_WICKETS) {
    return 'ALL_OUT';
  }
  if (legalBalls >= maxOvers * BALLS_PER_OVER) {
    return 'OVERS_COMPLETED';
  }
  return 'OVERS_COMPLETED';
}

export function determineHistoricalChaseResult(
  battingTeamName: string,
  bowlingTeamName: string,
  inningsNumber: number,
  totalRuns: number,
  wickets: number,
  firstInningsTotalRuns: number | null,
): string | null {
  if (inningsNumber !== 2 || firstInningsTotalRuns === null) {
    return null;
  }
  if (totalRuns > firstInningsTotalRuns) {
    const wktsRemaining = Math.max(0, MAX_WICKETS - wickets);
    return `${battingTeamName} won by ${wktsRemaining} ${wktsRemaining === 1 ? 'wicket' : 'wickets'}`;
  }
  if (firstInningsTotalRuns > totalRuns) {
    const margin = firstInningsTotalRuns - totalRuns;
    return `${bowlingTeamName} won by ${margin} ${margin === 1 ? 'run' : 'runs'}`;
  }
  return 'Match tied';
}

/**
 * Pure deterministic innings aggregation derived strictly from persisted cycle deliveries.
 * Handles wides, no-balls, zero denominators, partial overs, early chases, and all-out innings.
 */
export function aggregateInningsStatsFromBalls(
  input: AggregateInningsInput,
): InningsStatsSnapshot {
  const ordered = [...input.balls].sort((a, b) => a.seq - b.seq);
  const battersMap = new Map<string, InningsBatterSnapshot>();
  const bowlersMap = new Map<string, InningsBowlerSnapshot>();
  const oversMap = new Map<number, InningsOverSnapshot>();
  const wicketSequence: InningsWicketSnapshot[] = [];

  let wides = 0;
  let noBalls = 0;
  let asOfSeq = 0;

  const phaseAcc: Record<
    'powerplay' | 'middle' | 'death',
    { from: number; to: number; runs: number; wickets: number; legalBalls: number; touched: boolean }
  > = {
    powerplay: { from: 1, to: 6, runs: 0, wickets: 0, legalBalls: 0, touched: false },
    middle: { from: 7, to: 15, runs: 0, wickets: 0, legalBalls: 0, touched: false },
    death: { from: 16, to: 20, runs: 0, wickets: 0, legalBalls: 0, touched: false },
  };

  for (const ball of ordered) {
    if (ball.seq > asOfSeq) asOfSeq = ball.seq;
    if (ball.outcome === DeliveryOutcome.WIDE) wides += 1;
    if (ball.outcome === DeliveryOutcome.NO_BALL) noBalls += 1;

    // Batting aggregation (matches simulator rule: legal deliveries and NO_BALL count as balls faced)
    let batter = battersMap.get(ball.batterId);
    if (!batter) {
      batter = {
        playerId: ball.batterId,
        name: ball.batterName,
        runs: 0,
        ballsFaced: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
      };
      battersMap.set(ball.batterId, batter);
    }
    batter.runs += ball.batterRuns;
    if (ball.isLegal || ball.outcome === DeliveryOutcome.NO_BALL) {
      batter.ballsFaced += 1;
    }
    if (ball.outcome === DeliveryOutcome.FOUR) batter.fours += 1;
    if (ball.outcome === DeliveryOutcome.SIX) batter.sixes += 1;
    if (ball.isWicket) batter.isOut = true;

    // Bowling aggregation (simulator has no byes/leg-byes/run-outs; all extras & wickets belong to bowler)
    let bowler = bowlersMap.get(ball.bowlerId);
    if (!bowler) {
      bowler = {
        playerId: ball.bowlerId,
        name: ball.bowlerName,
        legalBalls: 0,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        economy: 0,
        dotBalls: 0,
        wides: 0,
        noBalls: 0,
      };
      bowlersMap.set(ball.bowlerId, bowler);
    }
    bowler.runsConceded += ball.totalRuns;
    if (ball.isLegal) bowler.legalBalls += 1;
    if (ball.isWicket) bowler.wickets += 1;
    if (ball.outcome === DeliveryOutcome.DOT) bowler.dotBalls += 1;
    if (ball.outcome === DeliveryOutcome.WIDE) bowler.wides += 1;
    if (ball.outcome === DeliveryOutcome.NO_BALL) bowler.noBalls += 1;

    // Over aggregation (zero-based overNumber)
    let over = oversMap.get(ball.overNumber);
    if (!over) {
      over = {
        overNumber: ball.overNumber,
        displayOver: ball.overNumber + 1,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
      };
      oversMap.set(ball.overNumber, over);
    }
    over.runs += ball.totalRuns;
    if (ball.isWicket) over.wickets += 1;
    if (ball.isLegal) over.legalBalls += 1;

    // Phase splits
    const phaseKey =
      ball.overNumber <= 5 ? 'powerplay' : ball.overNumber <= 14 ? 'middle' : 'death';
    const phase = phaseAcc[phaseKey];
    phase.touched = true;
    phase.runs += ball.totalRuns;
    if (ball.isWicket) phase.wickets += 1;
    if (ball.isLegal) phase.legalBalls += 1;

    if (ball.isWicket) {
      wicketSequence.push({
        seq: ball.seq,
        overNumber: ball.overNumber,
        displayOver: ball.overNumber + 1,
        overs: formatOvers(ball.legalBallsAfter),
        batterId: ball.batterId,
        batterName: ball.batterName,
        bowlerId: ball.bowlerId,
        bowlerName: ball.bowlerName,
        scoreAfter: ball.scoreAfter,
        wicketsAfter: ball.wicketsAfter,
      });
    }
  }

  // Deterministic tie-breaking for batting: runs DESC, strikeRate DESC, ballsFaced ASC, name ASC, playerId ASC
  const topBatters = Array.from(battersMap.values())
    .map((b) => ({
      ...b,
      strikeRate: calculateStrikeRate(b.runs, b.ballsFaced),
    }))
    .sort(
      (a, b) =>
        b.runs - a.runs ||
        b.strikeRate - a.strikeRate ||
        a.ballsFaced - b.ballsFaced ||
        a.name.localeCompare(b.name) ||
        a.playerId.localeCompare(b.playerId),
    )
    .slice(0, 3);

  // Deterministic tie-breaking for bowling: wickets DESC, runsConceded ASC, legalBalls DESC, name ASC, playerId ASC
  const topBowlers = Array.from(bowlersMap.values())
    .map((b) => ({
      ...b,
      overs: formatOvers(b.legalBalls),
      economy: calculateEconomy(b.runsConceded, b.legalBalls),
    }))
    .sort(
      (a, b) =>
        b.wickets - a.wickets ||
        a.runsConceded - b.runsConceded ||
        b.legalBalls - a.legalBalls ||
        a.name.localeCompare(b.name) ||
        a.playerId.localeCompare(b.playerId),
    )
    .slice(0, 3);

  // Deterministic tie-breaking for overs: runs DESC, wickets ASC, overNumber ASC
  const highestScoringOvers = Array.from(oversMap.values())
    .sort((a, b) => b.runs - a.runs || a.wickets - b.wickets || a.overNumber - b.overNumber)
    .slice(0, 3);

  const phases: InningsPhaseSnapshot[] = (['powerplay', 'middle', 'death'] as const)
    .filter((key) => phaseAcc[key].touched)
    .map((key) => {
      const p = phaseAcc[key];
      return {
        label: key,
        fromDisplayOver: p.from,
        toDisplayOver: p.to,
        runs: p.runs,
        wickets: p.wickets,
        legalBalls: p.legalBalls,
        overs: formatOvers(p.legalBalls),
        runRate: calculateCurrentRunRate(p.runs, p.legalBalls),
      };
    });

  const completionReason = determineCompletionReason(
    input.inningsNumber,
    input.totalRuns,
    input.wickets,
    input.legalBalls,
    input.maxOvers,
    input.targetRuns,
  );

  const chaseResultSummary = determineHistoricalChaseResult(
    input.battingTeamName,
    input.bowlingTeamName,
    input.inningsNumber,
    input.totalRuns,
    input.wickets,
    input.firstInningsTotalRuns,
  );

  return {
    matchId: input.matchId,
    cycleNumber: input.cycleNumber,
    inningsNumber: input.inningsNumber,
    battingTeamId: input.battingTeamId,
    battingTeamName: input.battingTeamName,
    battingTeamShortName: input.battingTeamShortName,
    bowlingTeamId: input.bowlingTeamId,
    bowlingTeamName: input.bowlingTeamName,
    bowlingTeamShortName: input.bowlingTeamShortName,
    totalRuns: input.totalRuns,
    wickets: input.wickets,
    legalBalls: input.legalBalls,
    overs: formatOvers(input.legalBalls),
    totalExtras: input.totalExtras,
    wides,
    noBalls,
    runRate: calculateCurrentRunRate(input.totalRuns, input.legalBalls),
    targetRuns: input.targetRuns,
    completionReason,
    asOfSeq: Math.max(1, asOfSeq),
    topBatters,
    topBowlers,
    highestScoringOvers,
    wicketSequence,
    phases,
    chaseResultSummary,
  };
}

/**
 * Shared analytics aggregation service. Reads exclusively from persisted match/innings/ball data.
 * Never holds match row locks or mutates live game state.
 */
@Injectable()
export class MatchAnalyticsService {
  constructor(
    @InjectRepository(Match)
    private readonly matchRepository: Repository<Match>,
    @InjectRepository(Innings)
    private readonly inningsRepository: Repository<Innings>,
    @InjectRepository(Ball)
    private readonly ballRepository: Repository<Ball>,
  ) {}

  async computeCompletedInningsSnapshot(
    matchId: string,
    cycleNumber: number,
    inningsNumber: number,
  ): Promise<{ innings: Innings; snapshot: InningsStatsSnapshot }> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
      relations: { teamA: true, teamB: true },
    });
    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const inningsRows = await this.inningsRepository.find({
      where: { matchId, cycleNumber },
      relations: { battingTeam: true, bowlingTeam: true },
      order: { inningsNumber: 'ASC' },
    });

    const targetInnings = inningsRows.find(
      (i) => Number(i.inningsNumber) === inningsNumber,
    );
    if (!targetInnings) {
      throw new NotFoundException(
        `Innings ${inningsNumber} for match '${matchId}' cycle ${cycleNumber} not found`,
      );
    }

    if (targetInnings.status !== InningsStatus.COMPLETED) {
      throw new Error(
        `Innings ${inningsNumber} for match '${matchId}' cycle ${cycleNumber} is not completed`,
      );
    }

    const firstInnings = inningsRows.find((i) => Number(i.inningsNumber) === 1) ?? null;

    // Reuses composite index IDX_balls_match_cycle_innings
    const balls = await this.ballRepository.find({
      where: { matchId, cycleNumber, inningsNumber },
      relations: { batter: true, bowler: true },
      order: { seq: 'ASC' },
    });

    const ballFacts: PureBallFact[] = balls.map((b) => ({
      seq: Number(b.seq),
      overNumber: Number(b.overNumber),
      batterId: b.batterId,
      batterName: b.batter?.name ?? 'Unknown batter',
      bowlerId: b.bowlerId,
      bowlerName: b.bowler?.name ?? 'Unknown bowler',
      outcome: b.outcome,
      batterRuns: Number(b.batterRuns),
      extraRuns: Number(b.extraRuns),
      totalRuns: Number(b.totalRuns),
      isLegal: b.isLegal,
      isWicket: b.isWicket,
      scoreAfter: Number(b.scoreAfter),
      wicketsAfter: Number(b.wicketsAfter),
      legalBallsAfter: Number(b.legalBallsAfter),
    }));

    const snapshot = aggregateInningsStatsFromBalls({
      matchId: match.id,
      cycleNumber,
      inningsNumber,
      maxOvers: Number(match.maxOvers),
      battingTeamId: targetInnings.battingTeamId,
      battingTeamName: targetInnings.battingTeam.name,
      battingTeamShortName: targetInnings.battingTeam.shortName,
      bowlingTeamId: targetInnings.bowlingTeamId,
      bowlingTeamName: targetInnings.bowlingTeam.name,
      bowlingTeamShortName: targetInnings.bowlingTeam.shortName,
      totalRuns: Number(targetInnings.totalRuns),
      wickets: Number(targetInnings.wickets),
      legalBalls: Number(targetInnings.legalBalls),
      totalExtras: Number(targetInnings.extras),
      targetRuns:
        targetInnings.targetRuns !== null ? Number(targetInnings.targetRuns) : null,
      firstInningsTotalRuns:
        inningsNumber === 2 && firstInnings ? Number(firstInnings.totalRuns) : null,
      balls: ballFacts,
    });

    return { innings: targetInnings, snapshot };
  }
}
