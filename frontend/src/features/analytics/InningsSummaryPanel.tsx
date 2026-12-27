import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button } from 'antd';
import { FileText, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ContentSourceBadge } from '../../components/common/ContentSourceBadge';
import { useAuth } from '../../contexts/AuthContext';
import { normalizeApiError } from '../../lib/apiError';
import {
  fetchInningsSummaries,
  generateInningsSummary,
} from '../../services/analyticsService';
import type {
  InningsSummariesListResponse,
} from '../../types/analytics';
import type { InningsSummaryWsEvent } from '../../types/realtime';
import { mergeInningsSummaryUpdate } from './wormChartReducer';

interface InningsSummaryPanelProps {
  matchId: string;
  cycleNumber: number;
  isHistorical: boolean;
  isOffline: boolean;
  reconnectTick: number;
  latestSummaryEvent: InningsSummaryWsEvent | null;
}

const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 429]);

function shouldRetryAnalyticsQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  const status = normalizeApiError(error).statusCode;
  if (status !== null && NON_RETRYABLE_STATUSES.has(status)) return false;
  return true;
}

export function InningsSummaryPanel({
  matchId,
  cycleNumber,
  isHistorical,
  isOffline,
  reconnectTick,
  latestSummaryEvent,
}: InningsSummaryPanelProps) {
  const { token, isAuthenticated, handleUnauthorized } = useAuth();
  const queryClient = useQueryClient();

  const [pendingInnings, setPendingInnings] = useState<number | null>(null);
  const [pollingExhausted, setPollingExhausted] = useState(false);
  const [feedbackByInnings, setFeedbackByInnings] = useState<
    Record<number, { type: 'info' | 'warning' | 'error'; message: string }>
  >({});

  const queryKey = ['innings-summaries', matchId, cycleNumber] as const;

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchInningsSummaries(matchId, cycleNumber, signal),
    staleTime: isHistorical ? 5 * 60_000 : 15_000,
    retry: shouldRetryAnalyticsQuery,
  });

  // Reset inline action feedback when match or cycle changes
  useEffect(() => {
    setFeedbackByInnings({});
    setPendingInnings(null);
    setPollingExhausted(false);
  }, [matchId, cycleNumber]);

  // Recover missed summaries after WebSocket reconnect
  useEffect(() => {
    if (reconnectTick > 0 && !isOffline) {
      setPollingExhausted(false);
      void refetch();
    }
  }, [reconnectTick, isOffline, refetch]);

  // Bounded asynchronous recovery if an innings_summary WS event is dropped while PROCESSING/PENDING
  const hasInFlightSummary = (data?.summaries ?? []).some(
    (s) => s.status === 'PROCESSING' || s.status === 'PENDING',
  );
  useEffect(() => {
    if (!hasInFlightSummary) {
      setPollingExhausted(false);
      return;
    }
    if (isOffline || pollingExhausted) return;
    let polls = 0;
    const maxPolls = 6;
    const timer = setInterval(() => {
      polls += 1;
      void refetch();
      if (polls >= maxPolls) {
        clearInterval(timer);
        setPollingExhausted(true);
      }
    }, 5000);
    return () => {
      clearInterval(timer);
    };
  }, [hasInFlightSummary, isOffline, pollingExhausted, matchId, cycleNumber, refetch]);

  // Apply live WS `innings_summary` updates strictly matching `(matchId, cycleNumber)`
  useEffect(() => {
    if (
      !latestSummaryEvent ||
      latestSummaryEvent.matchId !== matchId ||
      latestSummaryEvent.cycleNumber !== cycleNumber
    ) {
      return;
    }

    const current = queryClient.getQueryData<InningsSummariesListResponse>(queryKey);
    const hasRow = current?.summaries.some(
      (s) => s.inningsNumber === latestSummaryEvent.inningsNumber,
    );
    if (!hasRow) {
      void refetch();
      return;
    }

    queryClient.setQueryData<InningsSummariesListResponse>(queryKey, (prev) =>
      mergeInningsSummaryUpdate(prev, latestSummaryEvent),
    );
    if (latestSummaryEvent.status === 'GENERATED' && latestSummaryEvent.source === 'AI') {
      setFeedbackByInnings((prev) => {
        if (!prev[latestSummaryEvent.inningsNumber]) return prev;
        const next = { ...prev };
        delete next[latestSummaryEvent.inningsNumber];
        return next;
      });
    }
  }, [latestSummaryEvent, matchId, cycleNumber, queryClient, refetch]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleGenerate = async (inningsNumber: 1 | 2) => {
    if (isOffline) {
      setFeedbackByInnings((prev) => ({
        ...prev,
        [inningsNumber]: {
          type: 'warning',
          message: 'You are offline. Reconnect to generate an AI summary.',
        },
      }));
      return;
    }
    if (!token || pendingInnings !== null) return;

    setPendingInnings(inningsNumber);
    setFeedbackByInnings((prev) => ({ ...prev, [inningsNumber]: undefined! }));

    try {
      const res = await generateInningsSummary(matchId, inningsNumber, cycleNumber, token);
      queryClient.setQueryData<InningsSummariesListResponse>(queryKey, (prev) => {
        if (!prev) {
          return { matchId, cycleNumber, summaries: [res.summary] };
        }
        const idx = prev.summaries.findIndex(
          (s) => s.inningsNumber === res.summary.inningsNumber,
        );
        if (idx === -1) {
          return {
            ...prev,
            summaries: [...prev.summaries, res.summary].sort(
              (a, b) => a.inningsNumber - b.inningsNumber,
            ),
          };
        }
        const next = [...prev.summaries];
        next[idx] = res.summary;
        return { ...prev, summaries: next };
      });

      const msg =
        res.outcome === 'QUEUED'
          ? 'AI summary upgrade queued. Existing data summary remains visible until ready.'
          : res.outcome === 'ALREADY_PROCESSING'
            ? 'AI summary generation is already in progress.'
            : 'An AI summary is already available for this innings.';

      setFeedbackByInnings((prev) => ({
        ...prev,
        [inningsNumber]: { type: 'info', message: msg },
      }));
    } catch (err: unknown) {
      const normalized = normalizeApiError(
        err,
        'Unable to request AI summary generation right now.',
      );
      if (normalized.isUnauthorized) {
        handleUnauthorized();
      }
      setFeedbackByInnings((prev) => ({
        ...prev,
        [inningsNumber]: { type: 'error', message: normalized.message },
      }));
    } finally {
      setPendingInnings(null);
    }
  };

  const summaries = data?.summaries ?? [];

  return (
    <section aria-label="Innings summaries" className="kb-card space-y-3 p-4">
      <div className="space-y-0.5">
        <h3 className="flex items-center gap-2 text-base font-bold text-[var(--kb-text)]">
          <FileText className="h-4 w-4 text-[var(--kb-ai)]" aria-hidden="true" />
          Innings Summaries
        </h3>
        <p className="text-xs text-[var(--kb-text-muted)]">
          Verified highlights generated once an innings completes (Cycle {cycleNumber}).
        </p>
      </div>

      {isLoading ? (
        <div
          role="status"
          className="kb-card-elevated p-4 text-xs text-[var(--kb-text-muted)]"
        >
          Loading innings summaries...
        </div>
      ) : isError ? (
        <Alert
          type="error"
          showIcon
          title={normalizeApiError(error, 'Unable to load innings summaries.').message}
          action={
            <Button size="small" onClick={() => void refetch()}>
              Retry
            </Button>
          }
        />
      ) : summaries.length === 0 ? (
        <div className="kb-card-elevated p-4 text-xs text-[var(--kb-text-muted)]">
          No completed innings summaries exist for Cycle {cycleNumber} yet. Summaries appear once an innings finishes.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {summaries.map((item) => {
            const isAi = item.status === 'GENERATED' && item.source === 'AI';
            const isProcessing = item.status === 'PROCESSING';
            const isPending = item.status === 'PENDING';
            const canUpgrade = !isAi && !isProcessing;
            const feedback = feedbackByInnings[item.inningsNumber];
            const innNum = item.inningsNumber === 2 ? 2 : 1;

            return (
              <article
                key={`${item.cycleNumber}-${item.inningsNumber}`}
                className="kb-card-elevated flex flex-col gap-3 p-3.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-300">
                      Innings {item.inningsNumber} • {item.statsSnapshot.battingTeamShortName}
                    </p>
                    <p className="text-lg font-extrabold tabular-nums text-[var(--kb-text)]">
                      {item.statsSnapshot.totalRuns}/{item.statsSnapshot.wickets}{' '}
                      <span className="text-xs font-medium text-[var(--kb-text-muted)]">
                        ({item.statsSnapshot.overs} ov • RR{' '}
                        {Number.isFinite(item.statsSnapshot.runRate)
                          ? item.statsSnapshot.runRate.toFixed(2)
                          : '0.00'}
                        )
                      </span>
                    </p>
                  </div>
                  <ContentSourceBadge kind={isAi ? 'AI_GENERATED' : 'DATA_SUMMARY'} />
                </div>

                {isProcessing || isPending ? (
                  <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium">
                    <span className={isProcessing ? 'text-violet-200' : 'text-slate-300'}>
                      {pollingExhausted
                        ? 'Still processing on the server — check status to refresh.'
                        : isProcessing
                          ? 'AI upgrade in progress — showing verified data summary meanwhile.'
                          : 'Preparing summary — showing verified data summary meanwhile.'}
                    </span>
                    {pollingExhausted ? (
                      <Button
                        size="small"
                        disabled={isOffline}
                        onClick={() => {
                          setPollingExhausted(false);
                          void refetch();
                        }}
                      >
                        Refresh status
                      </Button>
                    ) : null}
                  </div>
                ) : null}

                {/* Plain text rendering only */}
                <p className="text-sm leading-relaxed text-[var(--kb-text)]">
                  {item.summary}
                </p>

                <ul className="list-disc space-y-1 pl-4 text-xs text-slate-300">
                  {item.highlights.map((highlight, idx) => (
                    <li key={idx}>{highlight}</li>
                  ))}
                </ul>

                {feedback?.message && !(isAi && feedback.type === 'info') ? (
                  <Alert
                    type={feedback.type}
                    showIcon
                    title={feedback.message}
                    role={feedback.type === 'error' ? 'alert' : 'status'}
                  />
                ) : null}

                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[var(--kb-border)] pt-2.5 text-[10px] text-[var(--kb-text-muted)]">
                  <span className="tabular-nums">
                    Seq #{item.asOfSeq} • Updated{' '}
                    {new Date(item.updatedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>

                  {canUpgrade ? (
                    isAuthenticated ? (
                      <Button
                        size="small"
                        loading={pendingInnings === item.inningsNumber}
                        disabled={isOffline || pendingInnings !== null}
                        icon={<Sparkles className="h-3 w-3" aria-hidden="true" />}
                        onClick={() => void handleGenerate(innNum)}
                      >
                        Generate AI Summary
                      </Button>
                    ) : (
                      <Link
                        to={`/login?redirect=${encodeURIComponent(`/match/${matchId}`)}`}
                        className="font-semibold text-violet-300 hover:text-violet-200"
                      >
                        Log in to generate AI summary
                      </Link>
                    )
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
