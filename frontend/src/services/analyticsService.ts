import { apiClient } from './apiClient';
import type {
  InningsScope,
  InningsSummariesListResponse,
  InningsSummaryGenerateResponse,
  MatchPlayersResponse,
  PlayerAnalysisRequest,
  PlayerAnalysisResponse,
  PlayerStatsResponse,
  WormChartResponse,
} from '../types/analytics';

export async function fetchWormChart(
  matchId: string,
  cycleNumber?: number,
  signal?: AbortSignal,
): Promise<WormChartResponse> {
  const response = await apiClient.get<WormChartResponse>(
    `/matches/${encodeURIComponent(matchId)}/worm`,
    {
      params: cycleNumber !== undefined ? { cycleNumber } : undefined,
      signal,
    },
  );
  return response.data;
}

export async function fetchInningsSummaries(
  matchId: string,
  cycleNumber?: number,
  signal?: AbortSignal,
): Promise<InningsSummariesListResponse> {
  const response = await apiClient.get<InningsSummariesListResponse>(
    `/matches/${encodeURIComponent(matchId)}/innings-summaries`,
    {
      params: cycleNumber !== undefined ? { cycleNumber } : undefined,
      signal,
    },
  );
  return response.data;
}

export async function generateInningsSummary(
  matchId: string,
  inningsNumber: 1 | 2,
  cycleNumber: number,
  token: string,
): Promise<InningsSummaryGenerateResponse> {
  const response = await apiClient.post<InningsSummaryGenerateResponse>(
    `/matches/${encodeURIComponent(matchId)}/innings-summaries/${inningsNumber}/generate`,
    { cycleNumber },
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );
  return response.data;
}

export async function fetchMatchPlayers(
  matchId: string,
  signal?: AbortSignal,
): Promise<MatchPlayersResponse> {
  const response = await apiClient.get<MatchPlayersResponse>(
    `/matches/${encodeURIComponent(matchId)}/players`,
    { signal },
  );
  return response.data;
}

export async function fetchPlayerStats(
  matchId: string,
  playerId: string,
  cycleNumber?: number,
  inningsScope: InningsScope = 'match',
  signal?: AbortSignal,
): Promise<PlayerStatsResponse> {
  const response = await apiClient.get<PlayerStatsResponse>(
    `/matches/${encodeURIComponent(matchId)}/players/${encodeURIComponent(playerId)}/stats`,
    {
      params: {
        ...(cycleNumber !== undefined ? { cycleNumber } : {}),
        innings: inningsScope,
      },
      signal,
    },
  );
  return response.data;
}

export async function analyzePlayer(
  matchId: string,
  playerId: string,
  payload: PlayerAnalysisRequest,
  token: string,
  signal?: AbortSignal,
): Promise<PlayerAnalysisResponse> {
  const response = await apiClient.post<PlayerAnalysisResponse>(
    `/matches/${encodeURIComponent(matchId)}/players/${encodeURIComponent(playerId)}/analysis`,
    payload,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      signal,
    },
  );
  return response.data;
}
