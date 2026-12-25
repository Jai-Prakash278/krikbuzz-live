import { DeliveryOutcome, InningsStatus } from '../../matches/enums/match.enums';

export interface SquadPlayerRef {
  id: string;
  battingOrder: number;
}

export interface EngineInningsState {
  inningsNumber: 1 | 2;
  status: InningsStatus;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  extras: number;
  maxLegalBalls: number;
  targetRuns: number | null;
  strikerId: string;
  nonStrikerId: string;
  currentBowlerId: string;
  lastBowlerId: string | null;
  nextBatterIndex: number;
  freeHitPending: boolean;
  deliveriesInCurrentOver: number;
  bowlerLegalBalls: Record<string, number>;
}

export interface AppliedBallRecord {
  overNumber: number;
  deliveryInOver: number;
  batterId: string;
  bowlerId: string;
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

export interface EngineDeliveryResult {
  ball: AppliedBallRecord;
  nextState: EngineInningsState;
  overCompleted: boolean;
  inningsCompleted: boolean;
}

export interface MatchResultSummary {
  winnerTeamId: string | null;
  resultSummary: string;
}

export const BALLS_PER_OVER = 6;
export const MAX_WICKETS = 10;
export const MAX_OVERS_PER_BOWLER_T20 = 4;
export const MAX_LEGAL_BALLS_PER_BOWLER_T20 = MAX_OVERS_PER_BOWLER_T20 * BALLS_PER_OVER;
