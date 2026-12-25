export type CommentarySource = 'TEMPLATE' | 'AI';

export type CommentaryStatus = 'PENDING' | 'GENERATED' | 'FALLBACK' | 'FAILED';

export interface CommentaryItem {
  seq: number;
  cycleNumber: number;
  commentary: string;
  source: CommentarySource;
  status: CommentaryStatus;
  updatedAt: string | null;
}

export interface CommentaryListResponse {
  matchId: string;
  commentary: CommentaryItem[];
}
