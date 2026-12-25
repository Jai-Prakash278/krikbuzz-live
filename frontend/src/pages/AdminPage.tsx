import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button } from 'antd';
import { Play, RefreshCw, Shield } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { OutcomePill } from '../components/common/OutcomePill';
import { AppLayout } from '../components/layout/AppLayout';
import { useAuth } from '../contexts/AuthContext';
import { normalizeApiError } from '../lib/apiError';
import { fetchMatches, simulateNextDelivery } from '../services/matchesService';
import type { SimulateDeliveryResponse } from '../types/match';

export function AdminPage() {
  const { token, handleUnauthorized } = useAuth();
  const queryClient = useQueryClient();
  const [lastResult, setLastResult] = useState<SimulateDeliveryResponse | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['matches'],
    queryFn: fetchMatches,
    refetchInterval: 5000,
  });

  const demoMatch = data?.matches.find((m) => m.id === 'demo') ?? data?.matches[0];

  const simulateMutation = useMutation({
    mutationFn: async (matchId: string) => {
      if (!token) {
        throw new Error('Authentication required');
      }
      return simulateNextDelivery(matchId, token);
    },
    onSuccess: (res) => {
      setActionError(null);
      setLastResult(res);
      void queryClient.invalidateQueries({ queryKey: ['matches'] });
    },
    onError: (err: unknown) => {
      const normalized = normalizeApiError(err, 'Unable to simulate the next delivery.');
      if (normalized.isUnauthorized) {
        handleUnauthorized();
      }
      setActionError(normalized.message);
    },
  });

  return (
    <AppLayout>
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/15 px-2.5 py-0.5 text-xs font-semibold text-violet-300 ring-1 ring-violet-500/35">
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              Administrator Console
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--kb-text)]">
              Match Simulator Controls
            </h1>
            <p className="text-sm text-[var(--kb-text-muted)]">
              Trigger an immediate simulated delivery through the canonical transactional processor.
            </p>
          </div>
          <Button
            icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
            onClick={() => void refetch()}
          >
            Refresh
          </Button>
        </div>

        {isLoading ? (
          <div className="kb-card p-6">
            <LoadingState label="Loading match state..." />
          </div>
        ) : isError ? (
          <ErrorState
            message={normalizeApiError(error, 'Could not load match state.').message}
            onRetry={() => void refetch()}
          />
        ) : !demoMatch ? (
          <div className="kb-card p-6 text-center text-sm text-[var(--kb-text-muted)]">
            No active match found.
          </div>
        ) : (
          <div className="kb-card space-y-5 p-5 sm:p-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="kb-card-elevated p-3">
                <p className="text-[11px] uppercase tracking-wider text-[var(--kb-text-muted)]">
                  Match
                </p>
                <p className="mt-1 text-base font-bold text-[var(--kb-text)]">
                  {demoMatch.teamA.shortName} vs {demoMatch.teamB.shortName}
                </p>
                <p className="text-xs text-[var(--kb-text-muted)]">ID: {demoMatch.id}</p>
              </div>
              <div className="kb-card-elevated p-3">
                <p className="text-[11px] uppercase tracking-wider text-[var(--kb-text-muted)]">
                  Score
                </p>
                <p className="mt-1 text-base font-bold text-emerald-300 tabular-nums">
                  {demoMatch.score}/{demoMatch.wickets} ({demoMatch.overs})
                </p>
                <p className="text-xs text-[var(--kb-text-muted)]">{demoMatch.status}</p>
              </div>
              <div className="kb-card-elevated p-3">
                <p className="text-[11px] uppercase tracking-wider text-[var(--kb-text-muted)]">
                  Cycle / Innings
                </p>
                <p className="mt-1 text-base font-bold text-[var(--kb-text)] tabular-nums">
                  Cycle {demoMatch.currentCycle} • Inn {demoMatch.currentInningsNumber}
                </p>
                <p className="text-xs text-[var(--kb-text-muted)]">{demoMatch.format}</p>
              </div>
              <div className="kb-card-elevated p-3">
                <p className="text-[11px] uppercase tracking-wider text-[var(--kb-text-muted)]">
                  Latest Seq
                </p>
                <p className="mt-1 text-base font-bold text-[var(--kb-text)] tabular-nums">
                  #{demoMatch.latestSeq}
                </p>
                <p className="text-xs text-[var(--kb-text-muted)]">Persistent cursor</p>
              </div>
            </div>

            {actionError ? (
              <Alert type="error" showIcon title={actionError} role="alert" />
            ) : null}

            {lastResult ? (
              <div className="kb-card-elevated flex flex-wrap items-center justify-between gap-3 border-emerald-500/40 p-4">
                <div className="flex items-center gap-3">
                  <OutcomePill outcome={lastResult.ball.outcome} />
                  <div>
                    <p className="text-sm font-semibold text-emerald-300">
                      Committed seq #{lastResult.ball.seq} ({lastResult.ball.outcome})
                    </p>
                    <p className="text-xs text-[var(--kb-text-muted)]">
                      {lastResult.ball.commentary}
                    </p>
                  </div>
                </div>
                <span className="text-sm font-bold text-[var(--kb-text)] tabular-nums">
                  {lastResult.match.score}/{lastResult.match.wickets} ({lastResult.match.overs})
                </span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--kb-border)] pt-4">
              <Button
                type="primary"
                size="large"
                loading={simulateMutation.isPending}
                disabled={simulateMutation.isPending}
                icon={<Play className="h-4 w-4" aria-hidden="true" />}
                onClick={() => simulateMutation.mutate(demoMatch.id)}
              >
                Generate next delivery
              </Button>
              <Link to={`/match/${encodeURIComponent(demoMatch.id)}`}>
                <Button size="large">Open live match centre</Button>
              </Link>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
