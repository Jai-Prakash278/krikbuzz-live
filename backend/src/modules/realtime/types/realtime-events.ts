import { BallDto } from '../../matches/dto/ball-response.dto';
import { ChatMessageResponseDto } from '../../chat/dto/chat-response.dto';
import { LeaderboardEntryDto } from '../../predictions/dto/leaderboard-response.dto';

export interface BallWsEvent extends BallDto {
  type: 'ball';
}

export type NonBallWsEventType =
  | 'prediction_settled'
  | 'prediction_window'
  | 'leaderboard'
  | 'chat'
  | 'commentary'
  | 'innings_summary';

export interface LeaderboardWsEvent {
  type: 'leaderboard';
  matchId: string;
  cycleNumber: number;
  leaderboard: LeaderboardEntryDto[];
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
  message: ChatMessageResponseDto;
}

export interface CommentaryWsEvent {
  type: 'commentary';
  matchId: string;
  cycleNumber: number;
  seq: number;
  commentary: string;
  source: 'AI' | 'TEMPLATE';
  updatedAt: string;
}

export interface InningsSummaryWsEvent {
  type: 'innings_summary';
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  asOfSeq: number;
  status: 'PENDING' | 'PROCESSING' | 'GENERATED' | 'FALLBACK' | 'FAILED';
  source: 'AI' | 'TEMPLATE';
  summary: string;
  highlights: [string, string, string];
  updatedAt: string;
}

export interface NonBallWsEvent<TPayload = unknown> {
  type: NonBallWsEventType;
  matchId: string;
  payload: TPayload;
  timestamp: string;
}

export type OutgoingNonBallWsEvent =
  | LeaderboardWsEvent
  | PredictionWindowWsEvent
  | ChatWsEvent
  | CommentaryWsEvent
  | InningsSummaryWsEvent
  | NonBallWsEvent;

export function serializeBallEvent(ball: BallDto): BallWsEvent {
  return {
    type: 'ball',
    ...ball,
    seq: Number(ball.seq),
  };
}
