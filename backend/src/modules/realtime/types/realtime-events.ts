import { BallDto } from '../../matches/dto/ball-response.dto';

export interface BallWsEvent extends BallDto {
  type: 'ball';
}

/**
 * Reserved union type for future match-scoped non-ball events.
 * These events do NOT carry or advance the persistent ball replay `seq` cursor.
 */
export type NonBallWsEventType =
  | 'prediction_settled'
  | 'leaderboard'
  | 'chat'
  | 'commentary'
  | 'innings_summary';

export interface NonBallWsEvent<TPayload = unknown> {
  type: NonBallWsEventType;
  matchId: string;
  payload: TPayload;
  timestamp: string;
}

export function serializeBallEvent(ball: BallDto): BallWsEvent {
  return {
    type: 'ball',
    ...ball,
    seq: Number(ball.seq),
  };
}
