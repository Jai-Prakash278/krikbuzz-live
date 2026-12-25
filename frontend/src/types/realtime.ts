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
