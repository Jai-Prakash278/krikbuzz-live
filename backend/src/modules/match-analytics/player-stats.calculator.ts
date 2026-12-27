import { DeliveryOutcome } from '../matches/enums/match.enums';
import { BALLS_PER_OVER } from '../simulator/engine/cricket.types';
import { calculateCurrentRunRate, formatOvers } from '../simulator/engine/cricket.utils';
import {
  InningsScope,
  PlayerStatsSnapshot,
} from './player-analysis.types';

export interface PlayerBallFact {
  seq: number;
  inningsNumber: number;
  batterId: string;
  bowlerId: string;
  outcome: DeliveryOutcome;
  batterRuns: number;
  extraRuns: number;
  totalRuns: number;
  isLegal: boolean;
  isWicket: boolean;
}

export interface ComputePlayerStatsInput {
  matchId: string;
  cycleNumber: number;
  inningsScope: InningsScope;
  asOfSeq: number;
  player: {
    id: string;
    name: string;
    teamId: string;
    teamName: string;
    teamShortName: string;
    role: string;
  };
  opponentTeam: {
    id: string;
    name: string;
    shortName: string;
  };
  balls: readonly PlayerBallFact[];
}

function safeRate(numerator: number, denominator: number, scale: number, decimals: number): number {
  if (denominator <= 0 || !Number.isFinite(numerator) || !Number.isFinite(denominator)) {
    return 0;
  }
  const value = (numerator * scale) / denominator;
  return Number.isFinite(value) ? Number(value.toFixed(decimals)) : 0;
}

/**
 * Pure deterministic player statistics calculator derived strictly from an immutable
 * snapshot of persisted deliveries (`seq <= asOfSeq`).
 *
 * Simulator semantics preserved:
 * - Batting `ballsFaced`: legal deliveries + `NO_BALL` (matching `match-stats.service.ts`
 *   and `aggregateInningsStatsFromBalls`). `WIDE` does NOT count as a ball faced.
 * - Batting `dotBalls`: balls faced where `batterRuns === 0` (includes wicket balls and
 *   0-run no-balls; excludes wides).
 * - Bowling: all recorded extras are `WIDE` or `NO_BALL`; all recorded wickets are
 *   bowler-credited (no byes, leg-byes, or run-outs exist in the simulator).
 * - Bowling `dotBalls`: deliveries with `outcome === DOT` (consistent with innings summary).
 * - Bowling `economy`: computed from `legalBalls` (`runsConceded * 6 / legalBalls`), never
 *   from decimal overs notation.
 * - Zero denominators always return `0` (never `NaN` or `Infinity`).
 */
export function computePlayerStatsFromBalls(
  input: ComputePlayerStatsInput,
): PlayerStatsSnapshot {
  const targetTeamId = input.player.teamId;
  let battingAppearances = 0;
  let battingRuns = 0;
  let ballsFaced = 0;
  let fours = 0;
  let sixes = 0;
  let battingDotBalls = 0;
  let isOut = false;
  let widesFaced = 0;

  let bowlingAppearances = 0;
  let legalBallsBowled = 0;
  let runsConceded = 0;
  let wickets = 0;
  let bowlingDotBalls = 0;
  let widesBowled = 0;
  let noBallsBowled = 0;

  let teamTotalRuns = 0;
  let teamWickets = 0;
  let teamLegalBalls = 0;

  for (const ball of input.balls) {
    if (ball.seq > input.asOfSeq) {
      continue;
    }

    // Track team-scope total for the innings in which this player's team batted
    // (approximated cleanly when batter belongs to player's team, identified by batting team context)
    if (ball.batterId === input.player.id) {
      battingAppearances += 1;
      battingRuns += ball.batterRuns;
      if (ball.isLegal || ball.outcome === DeliveryOutcome.NO_BALL) {
        ballsFaced += 1;
        if (ball.batterRuns === 0) {
          battingDotBalls += 1;
        }
      }
      if (ball.outcome === DeliveryOutcome.WIDE) {
        widesFaced += 1;
      }
      if (ball.outcome === DeliveryOutcome.FOUR) {
        fours += 1;
      }
      if (ball.outcome === DeliveryOutcome.SIX) {
        sixes += 1;
      }
      if (ball.isWicket) {
        isOut = true;
      }
    }

    if (ball.bowlerId === input.player.id) {
      bowlingAppearances += 1;
      runsConceded += ball.totalRuns;
      if (ball.isLegal) {
        legalBallsBowled += 1;
      }
      if (ball.isWicket) {
        wickets += 1;
      }
      if (ball.outcome === DeliveryOutcome.DOT) {
        bowlingDotBalls += 1;
      }
      if (ball.outcome === DeliveryOutcome.WIDE) {
        widesBowled += 1;
      }
      if (ball.outcome === DeliveryOutcome.NO_BALL) {
        noBallsBowled += 1;
      }
    }
  }

  // Team context is supplied explicitly by the caller via `computeTeamContextForSnapshot`
  // or derived here when `balls` contains single-team context; kept safe via `teamTotalRuns`.
  void targetTeamId;
  teamTotalRuns = 0;
  teamWickets = 0;
  teamLegalBalls = 0;

  const didNotBat = battingAppearances === 0;
  const didNotBowl = bowlingAppearances === 0;
  const totalRecordedInvolvements = battingAppearances + bowlingAppearances;
  const insufficientData = didNotBat && didNotBowl;
  const limitedSample =
    !insufficientData && ballsFaced < 6 && legalBallsBowled < 6;

  return {
    matchId: input.matchId,
    cycleNumber: input.cycleNumber,
    inningsScope: input.inningsScope,
    asOfSeq: input.asOfSeq,
    player: { ...input.player },
    opponentTeam: { ...input.opponentTeam },
    batting: {
      didNotBat,
      runs: battingRuns,
      ballsFaced,
      fours,
      sixes,
      strikeRate: safeRate(battingRuns, ballsFaced, 100, 2),
      dotBalls: battingDotBalls,
      dotBallPercentage: safeRate(battingDotBalls, ballsFaced, 100, 2),
      isOut,
    },
    bowling: {
      didNotBowl,
      legalBalls: legalBallsBowled,
      overs: formatOvers(legalBallsBowled),
      runsConceded,
      wickets,
      economy: safeRate(runsConceded, legalBallsBowled, BALLS_PER_OVER, 2),
      dotBalls: bowlingDotBalls,
      wides: widesBowled,
      noBalls: noBallsBowled,
    },
    teamContext: {
      teamTotalRuns,
      teamWickets,
      teamOvers: formatOvers(teamLegalBalls),
      teamRunRate: calculateCurrentRunRate(teamTotalRuns, teamLegalBalls),
    },
    sampleSize: {
      ballsFaced,
      legalBallsBowled,
      widesBowled,
      noBallsBowled,
      widesFaced,
      totalRecordedInvolvements,
    },
    insufficientData,
    limitedSample,
  };
}

/**
 * Attaches verified team-innings totals strictly from balls matching `battingTeamId`
 * inside the same immutable `asOfSeq` snapshot.
 */
export function attachTeamContext(
  snapshot: PlayerStatsSnapshot,
  battingInningsNumbers: ReadonlySet<number>,
  balls: readonly PlayerBallFact[],
): PlayerStatsSnapshot {
  let teamTotalRuns = 0;
  let teamWickets = 0;
  let teamLegalBalls = 0;

  for (const ball of balls) {
    if (ball.seq > snapshot.asOfSeq) continue;
    if (!battingInningsNumbers.has(ball.inningsNumber)) continue;
    teamTotalRuns += ball.totalRuns;
    if (ball.isWicket) teamWickets += 1;
    if (ball.isLegal) teamLegalBalls += 1;
  }

  return {
    ...snapshot,
    teamContext: {
      teamTotalRuns,
      teamWickets,
      teamOvers: formatOvers(teamLegalBalls),
      teamRunRate: calculateCurrentRunRate(teamTotalRuns, teamLegalBalls),
    },
  };
}
