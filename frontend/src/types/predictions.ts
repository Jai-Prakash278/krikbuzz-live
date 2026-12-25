export type PredictionBucket = '0-5' | '6-10' | '11+';

export type PredictionStatus = 'PENDING' | 'SETTLED' | 'CANCELLED';

export interface PredictionRecord {
  id: string;
  matchId: string;
  cycleNumber: number;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  status: PredictionStatus;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number | null;
  settledAt: string | null;
  createdAt: string;
}

export interface PredictionWindow {
  matchId: string;
  cycleNumber: number;
  innings: number | null;
  over: number | null;
  isOpen: boolean;
  allowedBuckets: PredictionBucket[];
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  totalPredictions: number;
  correctPredictions: number;
  adjacentPredictions: number;
  incorrectPredictions: number;
}

export interface LeaderboardResponse {
  matchId: string;
  cycleNumber: number;
  leaderboard: LeaderboardEntry[];
}
