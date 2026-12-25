import type { CommentarySource, CommentaryStatus } from './commentary';
import type { DeliveryOutcome } from './realtime';

export type MatchFormat = 'T20' | string;

export type MatchStatus = 'LIVE' | 'COMPLETED' | string;

export interface TeamSummary {
  id: string;
  name: string;
  shortName: string;
}

export interface MatchSummary {
  id: string;
  teamA: TeamSummary;
  teamB: TeamSummary;
  format: MatchFormat;
  status: MatchStatus;
  currentCycle: number;
  currentInningsNumber: number;
  maxOvers: number;
  battingTeamShortName: string;
  bowlingTeamShortName: string;
  score: number;
  wickets: number;
  extras: number;
  legalBalls: number;
  overs: string;
  currentRunRate: number;
  targetRuns: number | null;
  requiredRunRate: number | null;
  latestSeq: number;
  resultSummary: string | null;
  winnerTeamId: string | null;
}

export interface MatchesListResponse {
  matches: MatchSummary[];
}

export interface BallRecord {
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
  commentary: string;
  commentarySource: CommentarySource;
  commentaryStatus: CommentaryStatus;
  commentaryModel?: string | null;
  commentaryUpdatedAt?: string | null;
  createdAt: string;
}

export interface BallsListResponse {
  balls: BallRecord[];
}

export interface SimulateDeliveryResponse {
  ball: BallRecord;
  match: MatchSummary;
}
