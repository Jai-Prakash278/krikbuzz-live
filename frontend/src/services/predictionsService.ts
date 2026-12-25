import type {
  LeaderboardResponse,
  PredictionBucket,
  PredictionRecord,
  PredictionWindow,
} from '../types/predictions';
import { apiClient } from './apiClient';

export interface SubmitPredictionPayload {
  innings: number;
  over: number;
  bucket: PredictionBucket;
  cycleNumber?: number;
}

export interface MyPredictionsResponse {
  matchId: string;
  cycleNumber: number;
  predictions: PredictionRecord[];
}

export async function fetchPredictionWindow(matchId: string): Promise<PredictionWindow> {
  const response = await apiClient.get<PredictionWindow>(
    `/matches/${encodeURIComponent(matchId)}/predictions/window`,
  );
  return response.data;
}

export async function fetchMyPredictions(
  matchId: string,
  token: string,
  cycleNumber?: number,
): Promise<MyPredictionsResponse> {
  const response = await apiClient.get<MyPredictionsResponse>(
    `/matches/${encodeURIComponent(matchId)}/predictions/me`,
    {
      params: cycleNumber !== undefined ? { cycleNumber } : undefined,
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );
  return response.data;
}

export async function submitPredictionRequest(
  matchId: string,
  payload: SubmitPredictionPayload,
  token: string,
): Promise<PredictionRecord> {
  const response = await apiClient.post<PredictionRecord>(
    `/matches/${encodeURIComponent(matchId)}/predictions`,
    payload,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );
  return response.data;
}

export async function fetchLeaderboard(
  matchId: string,
  cycleNumber?: number,
): Promise<LeaderboardResponse> {
  const response = await apiClient.get<LeaderboardResponse>(
    `/matches/${encodeURIComponent(matchId)}/leaderboard`,
    {
      params: cycleNumber !== undefined ? { cycleNumber } : undefined,
    },
  );
  return response.data;
}
