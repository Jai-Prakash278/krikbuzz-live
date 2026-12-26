import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button } from 'antd';
import { CheckCircle2, Clock, Lock, ShieldAlert, Trophy } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { normalizeApiError } from '../../lib/apiError';
import {
  fetchMyPredictions,
  submitPredictionRequest,
} from '../../services/predictionsService';
import type {
  PredictionBucket,
  PredictionRecord,
  PredictionWindow,
} from '../../types/predictions';

const BUCKET_OPTIONS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: '0-5', label: '0–5 runs', hint: 'Quiet over' },
  { value: '6-10', label: '6–10 runs', hint: 'Steady scoring' },
  { value: '11+', label: '11+ runs', hint: 'Big over' },
];

interface PredictionPanelProps {
  matchId: string;
  currentCycle: number;
  predictionWindow: PredictionWindow | null;
  isOffline?: boolean;
  onRefreshWindow: () => void;
}

function PredictionStatusBadge({ pred }: { pred: PredictionRecord }) {
  if (pred.status === 'SETTLED') {
    const pts = pred.points ?? 0;
    const tone =
      pts === 10
        ? 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/40'
        : pts === 3
          ? 'bg-amber-500/20 text-amber-200 ring-amber-500/40'
          : 'bg-slate-700/80 text-slate-300 ring-slate-600';
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${tone}`}
      >
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        +{pts} pts
      </span>
    );
  }
  if (pred.status === 'CANCELLED') {
    return (
      <span className="inline-flex items-center rounded-full bg-slate-700/80 px-2 py-0.5 text-[10px] font-bold text-slate-400 ring-1 ring-slate-600">
        Cancelled
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-300 ring-1 ring-sky-500/35">
      <Clock className="h-3 w-3" aria-hidden="true" />
      Pending
    </span>
  );
}

export function PredictionPanel({
  matchId,
  currentCycle,
  predictionWindow,
  isOffline = false,
  onRefreshWindow,
}: PredictionPanelProps) {
  const { user, token, isAuthenticated, isAdmin, handleUnauthorized } = useAuth();
  const queryClient = useQueryClient();
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>('6-10');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const myPredictionsQuery = useQuery({
    queryKey: ['myPredictions', matchId, currentCycle, user?.id],
    queryFn: () => fetchMyPredictions(matchId, token!, currentCycle),
    enabled: Boolean(isAuthenticated && token && user),
    staleTime: 10_000,
  });

  const predictions = myPredictionsQuery.data?.predictions ?? [];

  const targetOver = predictionWindow?.over ?? null;
  const targetInnings = predictionWindow?.innings ?? null;
  const windowIsOpen = Boolean(
    predictionWindow?.isOpen && targetOver !== null && targetInnings !== null,
  );

  const existingForTarget =
    windowIsOpen && predictionWindow
      ? predictions.find(
          (p) =>
            p.cycleNumber === predictionWindow.cycleNumber &&
            p.innings === targetInnings &&
            p.over === targetOver,
        )
      : undefined;

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (isOffline) {
        throw new Error('You are offline. Reconnect to submit a prediction.');
      }
      if (!token || !predictionWindow || targetInnings === null || targetOver === null) {
        throw new Error('Prediction window is closed.');
      }
      return submitPredictionRequest(
        matchId,
        {
          innings: targetInnings,
          over: targetOver,
          bucket: selectedBucket,
          cycleNumber: predictionWindow.cycleNumber,
        },
        token,
      );
    },
    onSuccess: (record) => {
      setSubmitError(null);
      setSubmitSuccess(
        `Locked in "${record.bucket}" for Innings ${record.innings}, Over ${record.over + 1}.`,
      );
      void queryClient.invalidateQueries({
        queryKey: ['myPredictions', matchId, currentCycle, user?.id],
      });
    },
    onError: (error: unknown) => {
      setSubmitSuccess(null);
      const normalized = normalizeApiError(error, 'Could not submit prediction.');
      if (normalized.isUnauthorized) {
        handleUnauthorized();
      }
      setSubmitError(normalized.message);
      if (normalized.statusCode === 409) {
        onRefreshWindow();
        void queryClient.invalidateQueries({
          queryKey: ['myPredictions', matchId, currentCycle, user?.id],
        });
      }
    },
  });

  const recentUserPredictions = [...predictions]
    .sort((a, b) => b.innings - a.innings || b.over - a.over)
    .slice(0, 5);

  return (
    <section aria-label="Over predictions" className="kb-card space-y-4 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--kb-text)]">
            <Trophy className="h-4 w-4 text-amber-300" aria-hidden="true" />
            Predict the Over
          </h2>
          <p className="text-xs text-[var(--kb-text-muted)]">
            Exact bucket: 10 pts • Adjacent: 3 pts • Miss: 0 pts
          </p>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
            windowIsOpen
              ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40'
              : 'bg-slate-700/80 text-slate-300 ring-1 ring-slate-600'
          }`}
        >
          {windowIsOpen ? (
            'Open'
          ) : (
            <>
              <Lock className="h-2.5 w-2.5" aria-hidden="true" />
              Locked
            </>
          )}
        </span>
      </div>

      {!predictionWindow ? (
        <div className="kb-card-elevated p-3 text-xs text-[var(--kb-text-muted)]">
          Checking prediction window...
        </div>
      ) : !windowIsOpen ? (
        <div className="kb-card-elevated flex items-center gap-2.5 p-3 text-xs text-slate-300">
          <Lock className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
          <span>
            Predictions are currently locked. Wait for the next eligible unstarted over.
          </span>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="kb-card-elevated flex items-center justify-between px-3 py-2 text-xs">
            <span className="text-[var(--kb-text-muted)]">Target</span>
            <span className="font-bold text-[var(--kb-text)] tabular-nums">
              Innings {targetInnings}, Over {(targetOver ?? 0) + 1}
              <span className="ml-1.5 font-normal text-slate-400">
                (Cycle {predictionWindow.cycleNumber})
              </span>
            </span>
          </div>

          {!isAuthenticated ? (
            <div className="kb-card-elevated space-y-2.5 p-3 text-center">
              <p className="text-xs text-slate-300">
                Log in as a fan to predict runs in Over {(targetOver ?? 0) + 1}.
              </p>
              <Link to={`/login?redirect=${encodeURIComponent(`/match/${matchId}`)}`}>
                <Button type="primary" size="small" block>
                  Log in to predict
                </Button>
              </Link>
            </div>
          ) : isAdmin ? (
            <div className="kb-card-elevated flex items-start gap-2 p-3 text-xs text-slate-300">
              <ShieldAlert className="h-4 w-4 shrink-0 text-violet-300" aria-hidden="true" />
              <span>
                Administrator accounts cannot submit fan predictions. Sign in with a FAN account to play.
              </span>
            </div>
          ) : existingForTarget ? (
            <div className="kb-card-elevated flex items-center justify-between border-emerald-500/40 px-3 py-2.5 text-xs">
              <div>
                <p className="font-semibold text-emerald-300">
                  Prediction submitted: {existingForTarget.bucket} runs
                </p>
                <p className="text-[11px] text-[var(--kb-text-muted)]">
                  Settles automatically when Over {existingForTarget.over + 1} finishes.
                </p>
              </div>
              <PredictionStatusBadge pred={existingForTarget} />
            </div>
          ) : (
            <div className="space-y-3">
              <fieldset className="space-y-2">
                <legend className="sr-only">
                  Select predicted runs for Innings {targetInnings}, Over {(targetOver ?? 0) + 1}
                </legend>
                <div className="grid grid-cols-3 gap-2">
                  {BUCKET_OPTIONS.map((opt) => {
                    const selected = selectedBucket === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSelectedBucket(opt.value)}
                        className={`flex flex-col items-center justify-center rounded-xl border px-2 py-2.5 text-center transition-colors ${
                          selected
                            ? 'border-[var(--kb-accent)] bg-emerald-500/15 text-emerald-200'
                            : 'border-[var(--kb-border)] bg-[var(--kb-bg)] text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        <span className="text-xs font-extrabold sm:text-sm">{opt.label}</span>
                        <span className="text-[10px] text-[var(--kb-text-muted)]">{opt.hint}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {isOffline ? (
                <Alert
                  type="warning"
                  showIcon
                  title="You are offline. Reconnect to submit predictions."
                  role="status"
                />
              ) : null}
              {submitError ? (
                <Alert type="error" showIcon title={submitError} role="alert" />
              ) : null}
              {submitSuccess ? (
                <Alert type="success" showIcon title={submitSuccess} />
              ) : null}

              <Button
                type="primary"
                block
                loading={submitMutation.isPending}
                disabled={isOffline || submitMutation.isPending}
                onClick={() => submitMutation.mutate()}
              >
                {isOffline ? 'Offline — reconnect to predict' : `Submit prediction (${selectedBucket} runs)`}
              </Button>
            </div>
          )}
        </div>
      )}

      {isAuthenticated && recentUserPredictions.length > 0 ? (
        <div className="space-y-2 border-t border-[var(--kb-border)] pt-3">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-[var(--kb-text-muted)]">
            Your Recent Picks (Cycle {currentCycle})
          </h3>
          <ul className="space-y-1.5">
            {recentUserPredictions.map((pred) => (
              <li
                key={pred.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-[var(--kb-elevated)]/70 px-2.5 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-200 tabular-nums">
                    Inn {pred.innings} • Ov {pred.over + 1}:{' '}
                    <span className="text-emerald-300">{pred.bucket}</span>
                  </p>
                  {pred.status === 'SETTLED' && pred.actualRuns !== null ? (
                    <p className="text-[11px] text-[var(--kb-text-muted)] tabular-nums">
                      Actual: {pred.actualRuns} runs ({pred.actualBucket})
                    </p>
                  ) : null}
                </div>
                <PredictionStatusBadge pred={pred} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
