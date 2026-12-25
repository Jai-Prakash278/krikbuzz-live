import { InningsStatus, MatchStatus } from '../../matches/enums/match.enums';
import { BALLS_PER_OVER } from '../../simulator/engine/cricket.types';

export interface PredictionWindowInput {
  matchId: string;
  matchStatus: MatchStatus;
  cycleNumber: number;
  maxOvers: number;
  inningsNumber: number;
  inningsStatus: InningsStatus;
  legalBalls: number;
  /**
   * Count of ALL persisted deliveries (including illegal wides/no-balls) in the current over.
   * Ensures an over started by an illegal delivery is immediately locked.
   */
  deliveriesInCurrentOver: number;
}

export interface PredictionWindowCalculation {
  matchId: string;
  cycleNumber: number;
  innings: number | null;
  over: number | null;
  isOpen: boolean;
}

/**
 * Single authoritative pure calculation for the next eligible zero-based prediction target.
 */
export function calculatePredictionWindow(
  input: PredictionWindowInput,
): PredictionWindowCalculation {
  if (
    input.matchStatus === MatchStatus.COMPLETED ||
    input.inningsStatus === InningsStatus.COMPLETED
  ) {
    return {
      matchId: input.matchId,
      cycleNumber: input.cycleNumber,
      innings: null,
      over: null,
      isOpen: false,
    };
  }

  const currentOver = Math.floor(input.legalBalls / BALLS_PER_OVER);
  const currentOverStarted = input.deliveriesInCurrentOver > 0;
  const eligibleOver = currentOverStarted ? currentOver + 1 : currentOver;

  if (eligibleOver >= input.maxOvers) {
    return {
      matchId: input.matchId,
      cycleNumber: input.cycleNumber,
      innings: null,
      over: null,
      isOpen: false,
    };
  }

  return {
    matchId: input.matchId,
    cycleNumber: input.cycleNumber,
    innings: input.inningsNumber,
    over: eligibleOver,
    isOpen: true,
  };
}
