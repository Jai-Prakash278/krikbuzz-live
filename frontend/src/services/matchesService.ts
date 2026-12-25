import type {
  BallsListResponse,
  MatchesListResponse,
  MatchSummary,
  SimulateDeliveryResponse,
} from '../types/match';
import { apiClient } from './apiClient';

export async function fetchMatches(): Promise<MatchesListResponse> {
  const response = await apiClient.get<MatchesListResponse>('/matches');
  return response.data;
}

export async function fetchMatchById(matchId: string): Promise<MatchSummary> {
  const response = await apiClient.get<MatchSummary>(
    `/matches/${encodeURIComponent(matchId)}`,
  );
  return response.data;
}

export async function fetchMatchBallsSince(
  matchId: string,
  since: number = 0,
  cycleNumber?: number,
): Promise<BallsListResponse> {
  const safeSince = Number.isSafeInteger(since) && since >= 0 ? since : 0;
  const params: Record<string, number> = { since: safeSince };
  if (cycleNumber !== undefined) {
    params.cycleNumber = cycleNumber;
  }
  const response = await apiClient.get<BallsListResponse>(
    `/matches/${encodeURIComponent(matchId)}/balls`,
    { params },
  );
  return response.data;
}

export async function simulateNextDelivery(
  matchId: string,
  token: string,
): Promise<SimulateDeliveryResponse> {
  const response = await apiClient.post<SimulateDeliveryResponse>(
    `/matches/${encodeURIComponent(matchId)}/simulate`,
    {},
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );
  return response.data;
}
