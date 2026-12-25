import { DeliveryOutcome, InningsStatus } from '../../matches/enums/match.enums';
import {
  BALLS_PER_OVER,
  EngineDeliveryResult,
  EngineInningsState,
  MAX_LEGAL_BALLS_PER_BOWLER_T20,
  MAX_WICKETS,
  MatchResultSummary,
  SquadPlayerRef,
} from './cricket.types';
import { selectNextBowler } from './cricket.utils';

interface OutcomeEffect {
  batterRuns: number;
  extraRuns: number;
  isLegal: boolean;
  isWicket: boolean;
}

const OUTCOME_EFFECTS: Record<DeliveryOutcome, OutcomeEffect> = {
  [DeliveryOutcome.DOT]: { batterRuns: 0, extraRuns: 0, isLegal: true, isWicket: false },
  [DeliveryOutcome.SINGLE]: { batterRuns: 1, extraRuns: 0, isLegal: true, isWicket: false },
  [DeliveryOutcome.DOUBLE]: { batterRuns: 2, extraRuns: 0, isLegal: true, isWicket: false },
  [DeliveryOutcome.TRIPLE]: { batterRuns: 3, extraRuns: 0, isLegal: true, isWicket: false },
  [DeliveryOutcome.FOUR]: { batterRuns: 4, extraRuns: 0, isLegal: true, isWicket: false },
  [DeliveryOutcome.SIX]: { batterRuns: 6, extraRuns: 0, isLegal: true, isWicket: false },
  [DeliveryOutcome.WICKET]: { batterRuns: 0, extraRuns: 0, isLegal: true, isWicket: true },
  [DeliveryOutcome.WIDE]: { batterRuns: 0, extraRuns: 1, isLegal: false, isWicket: false },
  [DeliveryOutcome.NO_BALL]: { batterRuns: 0, extraRuns: 1, isLegal: false, isWicket: false },
};

export function applyDelivery(
  state: EngineInningsState,
  outcome: DeliveryOutcome,
  battingSquad: readonly SquadPlayerRef[],
  bowlingSquad: readonly SquadPlayerRef[],
  maxBallsPerBowler: number = MAX_LEGAL_BALLS_PER_BOWLER_T20,
): EngineDeliveryResult {
  if (state.status === InningsStatus.COMPLETED) {
    throw new Error('Cannot apply delivery to a completed innings');
  }
  if (state.totalRuns < 0 || state.extras < 0 || state.legalBalls < 0 || state.wickets < 0) {
    throw new Error('Innings state contains invalid negative values');
  }
  if (state.wickets >= MAX_WICKETS) {
    throw new Error('Cannot apply delivery: maximum wickets already reached');
  }
  if (state.legalBalls >= state.maxLegalBalls) {
    throw new Error('Cannot apply delivery: maximum legal balls already reached');
  }

  const effect = OUTCOME_EFFECTS[outcome];
  if (!effect) {
    throw new Error(`Unsupported delivery outcome: ${String(outcome)}`);
  }

  if (state.freeHitPending && effect.isWicket) {
    throw new Error('Ordinary wicket cannot occur on a free hit');
  }

  const deliveryRuns = effect.batterRuns + effect.extraRuns;
  const overNumber = Math.floor(state.legalBalls / BALLS_PER_OVER);
  const deliveryInOver = state.deliveriesInCurrentOver + 1;

  const scoreAfter = state.totalRuns + deliveryRuns;
  const extrasAfter = state.extras + effect.extraRuns;
  const legalBallsAfter = state.legalBalls + (effect.isLegal ? 1 : 0);
  const wicketsAfter = state.wickets + (effect.isWicket ? 1 : 0);

  // Free hit rules:
  // - NO_BALL sets freeHitPending = true
  // - WIDE preserves existing freeHitPending (does NOT consume free hit)
  // - Any legal delivery consumes freeHitPending
  let nextFreeHitPending = state.freeHitPending;
  if (outcome === DeliveryOutcome.NO_BALL) {
    nextFreeHitPending = true;
  } else if (effect.isLegal) {
    nextFreeHitPending = false;
  }

  const nextBowlerLegalBalls: Record<string, number> = { ...state.bowlerLegalBalls };
  if (effect.isLegal) {
    nextBowlerLegalBalls[state.currentBowlerId] =
      (nextBowlerLegalBalls[state.currentBowlerId] ?? 0) + 1;
  }

  let strikerId = state.strikerId;
  let nonStrikerId = state.nonStrikerId;
  let nextBatterIndex = state.nextBatterIndex;

  // Replace dismissed batter with next batter in batting order
  if (effect.isWicket && wicketsAfter < MAX_WICKETS) {
    const incomingBatter = battingSquad.find((p) => p.battingOrder === nextBatterIndex);
    if (!incomingBatter) {
      throw new Error(`No incoming batter found at battingOrder=${nextBatterIndex}`);
    }
    strikerId = incomingBatter.id;
    nextBatterIndex += 1;
  }

  // Rotate strike on odd batter runs (1 or 3)
  if (effect.batterRuns % 2 === 1) {
    [strikerId, nonStrikerId] = [nonStrikerId, strikerId];
  }

  const overCompleted = effect.isLegal && legalBallsAfter % BALLS_PER_OVER === 0;
  const targetAchieved =
    state.inningsNumber === 2 && state.targetRuns !== null && scoreAfter >= state.targetRuns;
  const inningsCompleted =
    targetAchieved || wicketsAfter >= MAX_WICKETS || legalBallsAfter >= state.maxLegalBalls;

  let currentBowlerId = state.currentBowlerId;
  let lastBowlerId = state.lastBowlerId;
  let nextDeliveriesInCurrentOver = deliveryInOver;

  if (overCompleted) {
    nextDeliveriesInCurrentOver = 0;
    if (!inningsCompleted) {
      // End of over: rotate strike and switch bowler (never consecutive overs)
      [strikerId, nonStrikerId] = [nonStrikerId, strikerId];
      lastBowlerId = currentBowlerId;
      currentBowlerId = selectNextBowler(
        bowlingSquad,
        lastBowlerId,
        nextBowlerLegalBalls,
        maxBallsPerBowler,
      );
    }
  }

  const nextState: EngineInningsState = {
    inningsNumber: state.inningsNumber,
    status: inningsCompleted ? InningsStatus.COMPLETED : InningsStatus.IN_PROGRESS,
    totalRuns: scoreAfter,
    wickets: wicketsAfter,
    legalBalls: legalBallsAfter,
    extras: extrasAfter,
    maxLegalBalls: state.maxLegalBalls,
    targetRuns: state.targetRuns,
    strikerId,
    nonStrikerId,
    currentBowlerId,
    lastBowlerId,
    nextBatterIndex,
    freeHitPending: inningsCompleted ? false : nextFreeHitPending,
    deliveriesInCurrentOver: nextDeliveriesInCurrentOver,
    bowlerLegalBalls: nextBowlerLegalBalls,
  };

  return {
    ball: {
      overNumber,
      deliveryInOver,
      batterId: state.strikerId,
      bowlerId: state.currentBowlerId,
      outcome,
      batterRuns: effect.batterRuns,
      extraRuns: effect.extraRuns,
      totalRuns: deliveryRuns,
      isLegal: effect.isLegal,
      isWicket: effect.isWicket,
      scoreAfter,
      wicketsAfter,
      legalBallsAfter,
    },
    nextState,
    overCompleted,
    inningsCompleted,
  };
}

export function determineMatchResult(
  teamA: { id: string; name: string },
  teamB: { id: string; name: string },
  innings1Runs: number,
  innings2Runs: number,
  innings2Wickets: number,
): MatchResultSummary {
  if (innings2Runs > innings1Runs) {
    const wicketsRemaining = MAX_WICKETS - innings2Wickets;
    const label = wicketsRemaining === 1 ? 'wicket' : 'wickets';
    return {
      winnerTeamId: teamB.id,
      resultSummary: `${teamB.name} won by ${wicketsRemaining} ${label}`,
    };
  }

  if (innings1Runs > innings2Runs) {
    const runMargin = innings1Runs - innings2Runs;
    const label = runMargin === 1 ? 'run' : 'runs';
    return {
      winnerTeamId: teamA.id,
      resultSummary: `${teamA.name} won by ${runMargin} ${label}`,
    };
  }

  return {
    winnerTeamId: null,
    resultSummary: 'Match tied',
  };
}
