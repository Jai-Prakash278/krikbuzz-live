import type { InningsSummarySource, InningsSummaryStatus } from './analytics';
import type { ChatMessage } from './chat';
import type { CommentarySource, CommentaryStatus } from './commentary';
import type { LeaderboardEntry } from './predictions';

export type ConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'stale'
  | 'offline'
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
  commentary?: string;
  commentarySource?: CommentarySource;
  commentaryStatus?: CommentaryStatus;
  commentaryModel?: string | null;
  commentaryUpdatedAt?: string | null;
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

export interface ChatWsEvent {
  type: 'chat';
  matchId: string;
  message: ChatMessage;
}

export interface CommentaryWsEvent {
  type: 'commentary';
  matchId: string;
  cycleNumber: number;
  seq: number;
  commentary: string;
  source: CommentarySource;
  updatedAt: string;
}

export interface InningsSummaryWsEvent {
  type: 'innings_summary';
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  asOfSeq: number;
  status: InningsSummaryStatus;
  source: InningsSummarySource;
  summary: string;
  highlights: [string, string, string];
  updatedAt: string;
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

export function isChatWsEvent(value: unknown): value is ChatWsEvent {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  if (obj.type !== 'chat' || typeof obj.matchId !== 'string') {
    return false;
  }
  if (typeof obj.message !== 'object' || obj.message === null) {
    return false;
  }
  const msg = obj.message as Record<string, unknown>;
  if (typeof msg.user !== 'object' || msg.user === null) {
    return false;
  }
  const user = msg.user as Record<string, unknown>;

  return (
    typeof msg.id === 'string' &&
    typeof msg.matchId === 'string' &&
    msg.matchId === obj.matchId &&
    typeof msg.cycleNumber === 'number' &&
    Number.isSafeInteger(msg.cycleNumber) &&
    msg.cycleNumber >= 1 &&
    typeof user.id === 'string' &&
    typeof user.name === 'string' &&
    typeof msg.text === 'string' &&
    msg.text.trim().length > 0 &&
    typeof msg.createdAt === 'string'
  );
}

export function isCommentaryWsEvent(value: unknown): value is CommentaryWsEvent {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    obj.type === 'commentary' &&
    typeof obj.matchId === 'string' &&
    obj.matchId.length > 0 &&
    typeof obj.cycleNumber === 'number' &&
    Number.isSafeInteger(obj.cycleNumber) &&
    obj.cycleNumber >= 1 &&
    typeof obj.seq === 'number' &&
    Number.isSafeInteger(obj.seq) &&
    obj.seq >= 1 &&
    typeof obj.commentary === 'string' &&
    obj.commentary.trim().length > 0 &&
    (obj.source === 'AI' || obj.source === 'TEMPLATE') &&
    typeof obj.updatedAt === 'string'
  );
}

const VALID_SUMMARY_STATUSES = new Set<string>([
  'PENDING',
  'PROCESSING',
  'GENERATED',
  'FALLBACK',
  'FAILED',
]);

export function isInningsSummaryWsEvent(value: unknown): value is InningsSummaryWsEvent {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    obj.type === 'innings_summary' &&
    typeof obj.matchId === 'string' &&
    obj.matchId.length > 0 &&
    typeof obj.cycleNumber === 'number' &&
    Number.isSafeInteger(obj.cycleNumber) &&
    obj.cycleNumber >= 1 &&
    (obj.inningsNumber === 1 || obj.inningsNumber === 2) &&
    typeof obj.asOfSeq === 'number' &&
    Number.isSafeInteger(obj.asOfSeq) &&
    obj.asOfSeq >= 1 &&
    typeof obj.status === 'string' &&
    VALID_SUMMARY_STATUSES.has(obj.status) &&
    (obj.source === 'AI' || obj.source === 'TEMPLATE') &&
    typeof obj.summary === 'string' &&
    obj.summary.trim().length > 0 &&
    Array.isArray(obj.highlights) &&
    obj.highlights.length === 3 &&
    obj.highlights.every((h) => typeof h === 'string' && h.trim().length > 0) &&
    typeof obj.updatedAt === 'string'
  );
}
