import type { LeaderboardEntry } from './predictions';

export type ConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected';

export type DeliveryOutcome =
  | 'DOT'
  | 'SINGLE'
  | 'DOUBLE'
  | 'TRIPLE'
  | 'FOUR'
  | 'SIX'
  | 'WICKET'
  | 'WIDE'
  | 'NO_BALL';

export interface BallWsEvent {
  type: 'ball';
  id?: string;
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  seq: number;
  overNumber: number;
  deliveryInOver: number;
  overs: string;
  batterId?: string;
  batterName: string;
  bowlerId?: string;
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
  createdAt: string;
}

export interface LeaderboardWsEvent {
  type: 'leaderboard';
  matchId: string;
  cycleNumber: number;
  leaderboard: LeaderboardEntry[];
}

export interface PredictionWindowWsEvent {
  type: 'prediction_window';
  matchId: string;
  cycleNumber: number;
  innings: number | null;
  over: number | null;
  isOpen: boolean;
}

const VALID_OUTCOMES = new Set<string>([
  'DOT',
  'SINGLE',
  'DOUBLE',
  'TRIPLE',
  'FOUR',
  'SIX',
  'WICKET',
  'WIDE',
  'NO_BALL',
]);

export function isBallWsEvent(value: unknown): value is BallWsEvent {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    obj.type === 'ball' &&
    typeof obj.matchId === 'string' &&
    typeof obj.seq === 'number' &&
    Number.isSafeInteger(obj.seq) &&
    obj.seq >= 1 &&
    typeof obj.cycleNumber === 'number' &&
    Number.isSafeInteger(obj.cycleNumber) &&
    typeof obj.inningsNumber === 'number' &&
    Number.isSafeInteger(obj.inningsNumber) &&
    typeof obj.overNumber === 'number' &&
    Number.isSafeInteger(obj.overNumber) &&
    typeof obj.deliveryInOver === 'number' &&
    Number.isSafeInteger(obj.deliveryInOver) &&
    typeof obj.overs === 'string' &&
    typeof obj.outcome === 'string' &&
    VALID_OUTCOMES.has(obj.outcome) &&
    typeof obj.batterName === 'string' &&
    typeof obj.bowlerName === 'string' &&
    typeof obj.batterRuns === 'number' &&
    typeof obj.extraRuns === 'number' &&
    typeof obj.totalRuns === 'number' &&
    typeof obj.isLegal === 'boolean' &&
    typeof obj.isWicket === 'boolean' &&
    typeof obj.scoreAfter === 'number' &&
    typeof obj.wicketsAfter === 'number' &&
    typeof obj.legalBallsAfter === 'number' &&
    typeof obj.createdAt === 'string'
  );
}

function isLeaderboardEntry(value: unknown): value is LeaderboardEntry {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.rank === 'number' &&
    Number.isSafeInteger(obj.rank) &&
    typeof obj.userId === 'string' &&
    typeof obj.name === 'string' &&
    typeof obj.points === 'number' &&
    Number.isSafeInteger(obj.points) &&
    typeof obj.totalPredictions === 'number' &&
    typeof obj.correctPredictions === 'number' &&
    typeof obj.adjacentPredictions === 'number' &&
    typeof obj.incorrectPredictions === 'number'
  );
}

export function isLeaderboardWsEvent(value: unknown): value is LeaderboardWsEvent {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    obj.type === 'leaderboard' &&
    typeof obj.matchId === 'string' &&
    typeof obj.cycleNumber === 'number' &&
    Number.isSafeInteger(obj.cycleNumber) &&
    obj.cycleNumber >= 1 &&
    Array.isArray(obj.leaderboard) &&
    obj.leaderboard.every(isLeaderboardEntry)
  );
}

export function isPredictionWindowWsEvent(
  value: unknown,
): value is PredictionWindowWsEvent {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  const validInnings =
    obj.innings === null || (typeof obj.innings === 'number' && (obj.innings === 1 || obj.innings === 2));
  const validOver =
    obj.over === null ||
    (typeof obj.over === 'number' && Number.isSafeInteger(obj.over) && obj.over >= 0 && obj.over <= 19);

  return (
    obj.type === 'prediction_window' &&
    typeof obj.matchId === 'string' &&
    typeof obj.cycleNumber === 'number' &&
    Number.isSafeInteger(obj.cycleNumber) &&
    obj.cycleNumber >= 1 &&
    validInnings &&
    validOver &&
    typeof obj.isOpen === 'boolean'
  );
}
