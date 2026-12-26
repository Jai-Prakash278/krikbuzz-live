import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ConnectionStatusBadge } from '../../components/common/ConnectionStatusBadge';
import type { FirstInningsSummary } from './matchStateReducer';
import type { BallRecord, MatchSummary } from '../../types/match';
import type { ConnectionStatus } from '../../types/realtime';
import { BALLS_PER_OVER } from '../../utils/cricket';

interface LiveScoreboardProps {
  match: MatchSummary;
  firstInningsSummary: FirstInningsSummary | null;
  targetRuns: number | null;
  latestBall: BallRecord | null;
  connectionStatus: ConnectionStatus;
  hasGap?: boolean;
  scoreTick: number;
  onRetryConnection: () => void;
}

export function LiveScoreboard({
  match,
  firstInningsSummary,
  targetRuns,
  latestBall,
  connectionStatus,
  hasGap = false,
  scoreTick,
  onRetryConnection,
}: LiveScoreboardProps) {
  const isLive = match.status === 'LIVE';
  const isSecondInnings = match.currentInningsNumber === 2;
  const maxLegalBalls = match.maxOvers * BALLS_PER_OVER;
  const runsRemaining =
    targetRuns !== null ? Math.max(0, targetRuns - match.score) : null;
  const ballsRemaining =
    targetRuns !== null ? Math.max(0, maxLegalBalls - match.legalBalls) : null;

  const isFeedHealthy = connectionStatus === 'connected' && !hasGap;
  const isOffline = connectionStatus === 'offline';
  const isStaleStream = connectionStatus === 'stale';
  const isDegraded =
    hasGap ||
    isOffline ||
    isStaleStream ||
    connectionStatus === 'disconnected' ||
    connectionStatus === 'reconnecting';

  const bannerMessage = isOffline
    ? 'You appear to be offline — showing last known score. Updates will resume automatically when your connection returns.'
    : isStaleStream
      ? 'Live feed appears stale (no recent ball updates) — score may be outdated.'
      : hasGap || connectionStatus === 'reconnecting'
        ? 'Reconnecting and syncing missed deliveries — showing last confirmed score.'
        : 'Disconnected from live feed — score may be outdated.';

  const bannerClasses =
    isOffline || connectionStatus === 'disconnected'
      ? 'border-red-500/35 bg-red-500/10 text-red-200'
      : isStaleStream
        ? 'border-orange-500/35 bg-orange-500/10 text-orange-200'
        : 'border-amber-500/30 bg-amber-500/10 text-amber-200';

  const isFirstInnings = match.currentInningsNumber === 1;
  const battingTeam = isFirstInnings ? match.teamA : match.teamB;
  const bowlingTeam = isFirstInnings ? match.teamB : match.teamA;

  return (
    <section
      aria-label="Live scoreboard"
      className="kb-card overflow-hidden bg-gradient-to-br from-[#101A2E] via-[#151E2E] to-[#112026]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--kb-border)] px-4 py-2.5 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Link
            to="/"
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-[var(--kb-text-muted)] no-underline hover:bg-[var(--kb-elevated)] hover:text-[var(--kb-text)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Matches
          </Link>
          <span className="text-[var(--kb-border)]" aria-hidden="true">
            |
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
              isLive && isFeedHealthy
                ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40'
                : 'bg-slate-700/70 text-slate-200 ring-1 ring-slate-600'
            }`}
          >
            {isLive && isFeedHealthy ? (
              <span
                className="kb-live-pulse h-1.5 w-1.5 rounded-full bg-emerald-400"
                aria-hidden="true"
              />
            ) : null}
            {isLive && !isFeedHealthy ? 'Match: LIVE (last known)' : match.status}
          </span>
          <span className="text-xs text-[var(--kb-text-muted)]">
            {match.format} • Cycle {match.currentCycle} • Inn {match.currentInningsNumber}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden text-[11px] text-[var(--kb-text-muted)] tabular-nums sm:inline">
            Seq #{match.latestSeq}
          </span>
          <ConnectionStatusBadge
            status={connectionStatus}
            hasGap={hasGap}
            onRetry={onRetryConnection}
            compact
          />
        </div>
      </div>

      {isDegraded ? (
        <div
          role="status"
          aria-live="polite"
          className={`flex items-center gap-2 border-b px-4 py-2 text-xs font-medium sm:px-5 ${bannerClasses}`}
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{bannerMessage}</span>
        </div>
      ) : null}

      <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[1.2fr_1fr] lg:items-center">
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-sm font-black text-emerald-300 ring-1 ring-emerald-500/40 sm:h-12 sm:w-12 sm:text-base">
                {battingTeam.shortName}
              </span>
              <div>
                <h1 className="text-lg font-extrabold tracking-tight text-[var(--kb-text)] sm:text-2xl">
                  {battingTeam.name}{' '}
                  <span className="text-sm font-medium text-[var(--kb-text-muted)]">
                    vs {bowlingTeam.name}
                  </span>
                </h1>
                <p className="text-xs text-[var(--kb-text-muted)]">
                  {battingTeam.shortName} batting • {bowlingTeam.shortName} bowling
                </p>
              </div>
            </div>

            <div className="flex items-baseline gap-2.5 tabular-nums">
              <span
                key={scoreTick}
                className="kb-score-flash text-3xl font-black tracking-tight text-[var(--kb-text)] sm:text-4xl"
              >
                {match.score}/{match.wickets}
              </span>
              <span className="text-sm font-semibold text-[var(--kb-text-muted)] sm:text-base">
                ({match.overs} / {match.maxOvers}.0 ov)
              </span>
            </div>
          </div>

          {isSecondInnings && firstInningsSummary ? (
            <p className="text-xs font-medium text-slate-300 tabular-nums sm:text-sm">
              1st Innings:{' '}
              <strong className="text-[var(--kb-text)]">
                {firstInningsSummary.battingShortName} {firstInningsSummary.totalRuns}/
                {firstInningsSummary.wickets} ({firstInningsSummary.overs} ov)
              </strong>
              {targetRuns !== null ? (
                <span className="ml-2 text-amber-300">• Target {targetRuns}</span>
              ) : null}
            </p>
          ) : null}

          {match.resultSummary ? (
            <div className="inline-flex items-center rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-300 ring-1 ring-emerald-500/35 sm:text-sm">
              {match.resultSummary}
            </div>
          ) : isSecondInnings && targetRuns !== null && runsRemaining !== null && ballsRemaining !== null ? (
            <p className="text-xs font-semibold text-amber-200 tabular-nums sm:text-sm">
              {battingTeam.shortName} need {runsRemaining} run{runsRemaining === 1 ? '' : 's'} from{' '}
              {ballsRemaining} ball{ballsRemaining === 1 ? '' : 's'}
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-2">
          <div className="kb-card-elevated px-3 py-2">
            <p className="text-[11px] uppercase tracking-wider text-[var(--kb-text-muted)]">
              Run Rate
            </p>
            <p className="mt-0.5 text-base font-bold text-[var(--kb-text)] tabular-nums">
              {match.currentRunRate.toFixed(2)}
            </p>
          </div>
          <div className="kb-card-elevated px-3 py-2">
            <p className="text-[11px] uppercase tracking-wider text-[var(--kb-text-muted)]">
              {targetRuns !== null ? 'Req Rate' : 'Extras'}
            </p>
            <p className="mt-0.5 text-base font-bold text-[var(--kb-text)] tabular-nums">
              {targetRuns !== null
                ? match.requiredRunRate !== null
                  ? match.requiredRunRate.toFixed(2)
                  : '—'
                : match.extras}
            </p>
          </div>
          <div className="kb-card-elevated px-3 py-2">
            <p className="text-[11px] uppercase tracking-wider text-[var(--kb-text-muted)]">
              Last Batter
            </p>
            <p className="mt-0.5 truncate text-xs font-semibold text-slate-100 sm:text-sm">
              {latestBall?.batterName || 'Awaiting ball'}
            </p>
          </div>
          <div className="kb-card-elevated px-3 py-2">
            <p className="text-[11px] uppercase tracking-wider text-[var(--kb-text-muted)]">
              Last Bowler
            </p>
            <p className="mt-0.5 truncate text-xs font-semibold text-slate-100 sm:text-sm">
              {latestBall?.bowlerName || 'Awaiting ball'}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
