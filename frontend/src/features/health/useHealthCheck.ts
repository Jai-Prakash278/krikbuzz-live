import { useQuery } from '@tanstack/react-query';
import { fetchHealthStatus } from '../../services/healthService';
import type { HealthResponse } from '../../types/health';

export const HEALTH_QUERY_KEY = ['health'] as const;

export function useHealthCheck() {
  return useQuery<HealthResponse, Error>({
    queryKey: HEALTH_QUERY_KEY,
    queryFn: fetchHealthStatus,
    retry: 1,
    refetchOnWindowFocus: false,
    staleTime: 15_000,
  });
}
