export interface AskMatchRequest {
  question: string;
}

export type AskMatchSource = 'AI' | 'DATABASE';

export interface AskMatchResponse {
  answer: string;
  matchId: string;
  cycleNumber: number;
  asOfSeq: number;
  source: AskMatchSource;
  supported: boolean;
}
