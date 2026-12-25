import { apiClient } from './apiClient';
import type { CommentaryListResponse } from '../types/commentary';
import type { AskMatchRequest, AskMatchResponse } from '../types/qa';

export async function askMatch(
  matchId: string,
  payload: AskMatchRequest,
  token: string,
): Promise<AskMatchResponse> {
  const response = await apiClient.post<AskMatchResponse>(
    `/matches/${encodeURIComponent(matchId)}/ask`,
    payload,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );
  return response.data;
}

export async function fetchMatchCommentary(
  matchId: string,
  since: number = 0,
  limit: number = 50,
): Promise<CommentaryListResponse> {
  const response = await apiClient.get<CommentaryListResponse>(
    `/matches/${encodeURIComponent(matchId)}/commentary`,
    {
      params: { since, limit },
    },
  );
  return response.data;
}
