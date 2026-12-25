import { BallDto } from '../dto/ball-response.dto';
import { MatchSummaryDto } from '../dto/match-response.dto';

export interface BallCommittedEvent {
  type: 'ball';
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  overNumber: number;
  deliveryInOver: number;
  seq: number;
  ball: BallDto;
  match: MatchSummaryDto;
  overCompleted: boolean;
  inningsCompleted: boolean;
  matchCompleted: boolean;
  committedAt: string;
}

export type BallCommittedListener = (event: BallCommittedEvent) => void;
