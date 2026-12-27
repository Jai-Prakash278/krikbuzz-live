import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ConnectionStatusBadge } from '../../components/common/ConnectionStatusBadge';
import { SurfaceCard } from '../../components/common/SurfaceCard';
import { TeamBadge } from '../../components/common/TeamBadge';
import { getTeamAccentClasses } from '../../components/common/teamAccent';
import type { BallRecord, MatchSummary } from '../../types/match';
import type { ConnectionStatus } from '../../types/realtime';
import { BALLS_PER_OVER, buildInningsScorecard } from '../../utils/cricket';
import type { FirstInningsSummary } from './matchStateReducer';

interface LiveScoreboardProps {
  match: MatchSummary;
  firstInningsSummary: FirstInningsSummary | null;
  targetRuns: number | null;
  latestBall: BallRecord | null;
  cycleBalls?: readonly BallRecord[];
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
  cycleBalls = [],
  connectionStatus,
  hasGap = false,
  scoreTick,
  onRetryConnection,
}: LiveScoreboardProps) {
  const isLive = match.status === 'LIVE';
  const isCompleted = match.status === 'COMPLETED';
  const isSecondInnings = match.currentInningsNumber === 2;
  const maxLegalBalls = Math.max(1, match.maxOvers) * BALLS_PER_OVER;

  // Respect actual API batting team identity rather than assuming teamA always bats first
  const firstInningsShort =
    firstInningsSummary?.battingShortName ??
    (match.currentInningsNumber === 1
      ? match.battingTeamShortName
      : match.bowlingTeamShortName);

  const firstTeam =
    firstInningsShort === match.teamA.shortName ? match.teamA : match.teamB;
  const secondTeam =
    firstTeam.id === match.teamA.id ? match.teamB : match.teamA;

  const firstAccent = getTeamAccentClasses(firstTeam.shortName);
  const secondAccent = getTeamAccentClasses(secondTeam.shortName);

  const isFirstBatting = !isCompleted && !isSecondInnings;
  const isSecondBatting = !isCompleted && isSecondInnings;

  // Never fabricate 1st-innings score from targetRuns - 1
  const firstScore = isSecondInnings || isCompleted
    ? firstInningsSummary
      ? `${firstInningsSummary.totalRuns}/${firstInningsSummary.wickets}`
      : '—'
    : `${match.score}/${match.wickets}`;
  const firstOvers = isSecondInnings || isCompleted
    ? firstInningsSummary
      ? `${firstInningsSummary.overs} ov`
      : '1st Inn'
    : `${match.overs} / ${match.maxOvers}.0 ov`;
  const firstRole = isCompleted ? '1st Inn' : isFirstBatting ? 'Batting' : '1st Inn';

  const secondScore =
    isSecondInnings || isCompleted ? `${match.score}/${match.wickets}` : '—';
  const secondOvers =
    isSecondInnings || isCompleted
      ? `${match.overs} / ${match.maxOvers}.0 ov`
      : 'Yet to bat';
  const secondRole = isCompleted ? '2nd Inn' : isSecondBatting ? 'Batting' : 'Yet to bat';

  // Truthful chase calculations using integer legalBalls (never decimal overs)
  const hasChaseTarget = isSecondInnings && !isCompleted && targetRuns !== null;
  const runsRemaining =
    hasChaseTarget && targetRuns !== null ? Math.max(0, targetRuns - match.score) : null;
  const ballsRemaining = hasChaseTarget
    ? Math.max(0, maxLegalBalls - match.legalBalls)
    : null;
  const isTargetReached =
    hasChaseTarget && targetRuns !== null && match.score >= targetRuns;
  const isAllOut = hasChaseTarget && match.wickets >= 10;

  let chaseLine: string | null = null;
  if (match.resultSummary) {
    chaseLine = match.resultSummary;
  } else if (isCompleted) {
    chaseLine = 'Match completed';
  } else if (isTargetReached) {
    chaseLine = `${secondTeam.name} reached the target`;
  } else if (isAllOut) {
    chaseLine = `${secondTeam.name} all out`;
  } else if (hasChaseTarget && runsRemaining !== null && ballsRemaining !== null) {
    chaseLine =
      ballsRemaining === 0
        ? `No balls remaining • ${secondTeam.name} need ${runsRemaining}`
        : `${secondTeam.name} need ${runsRemaining} run${runsRemaining === 1 ? '' : 's'} from ${ballsRemaining} ball${ballsRemaining === 1 ? '' : 's'}`;
  }

  const reqRateDisplay =
    match.requiredRunRate !== null && Number.isFinite(match.requiredRunRate)
      ? match.requiredRunRate.toFixed(2)
      : '—';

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

  // Verified stats for the most recent delivery's batter and bowler (only from current cycle balls)
  const latestPlayerStats = useMemo(() => {
    if (!latestBall || cycleBalls.length === 0) return null;
    const scorecard = buildInningsScorecard(cycleBalls, latestBall.inningsNumber);
    if (!scorecard) return null;
    const batterKey = latestBall.batterId ?? latestBall.batterName;
    const bowlerKey = latestBall.bowlerId ?? latestBall.bowlerName;
    return {
      batter: scorecard.batters.find((b) => b.key === batterKey) ?? null,
      bowler: scorecard.bowlers.find((b) => b.key === bowlerKey) ?? null,
    };
  }, [cycleBalls, latestBall]);

  const showLiveBadge = isLive && isFeedHealthy;

  return (
    <SurfaceCard className="overflow-hidden">
      {/* Top status bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-kb-border bg-kb-inset/60 px-4 py-2.5 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Link
            to="/"
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-kb-text-muted no-underline transition-colors hover:bg-kb-elevated hover:text-kb-text"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Matches
          </Link>
          <span className="text-kb-border" aria-hidden="true">
            |
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${showLiveBadge
              ? 'bg-emerald-500/15 text-kb-accent ring-1 ring-emerald-500/40'
              : isCompleted
                ? 'bg-slate-700/70 text-slate-200 ring-1 ring-slate-600'
                : 'bg-amber-500/15 text-amber-200 ring-1 ring-amber-500/35'
              }`}
          >
            {showLiveBadge ? (
              <span
                className="kb-live-pulse h-1.5 w-1.5 rounded-full bg-kb-accent"
                aria-hidden="true"
              />
            ) : null}
            {isLive && !isFeedHealthy ? 'LIVE • Last known' : match.status}
          </span>
          <h1 className="text-xs font-semibold text-kb-text-secondary sm:text-sm">
            {firstTeam.name} vs {secondTeam.name}
          </h1>
          <span className="hidden text-xs text-kb-text-muted md:inline">
            • {match.format} • Simulated Match • Cycle {match.currentCycle}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {targetRuns !== null && (isSecondInnings || isCompleted) ? (
            <span className="kb-tabular hidden rounded-md border border-kb-border bg-kb-surface px-2 py-0.5 text-[11px] font-semibold text-kb-text-secondary sm:inline">
              Target {targetRuns}
            </span>
          ) : null}
          <span className="kb-tabular hidden text-[11px] text-kb-text-muted lg:inline">
            Seq #{match.latestSeq}
          </span>
          {/* Mobile-only badge to avoid duplicating AppHeader's desktop ConnectionStatusBadge */}
          <div className="sm:hidden">
            <ConnectionStatusBadge
              status={connectionStatus}
              hasGap={hasGap}
              onRetry={onRetryConnection}
              compact
            />
          </div>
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

      {/* Main score cards */}
      <div className="space-y-3 p-4 sm:p-5">
        <div className="grid gap-3 md:grid-cols-2">
          {/* Team 1 (1st innings batting team) */}
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors sm:p-4 ${isFirstBatting
              ? `${firstAccent.border} bg-kb-inset`
              : 'border-kb-border bg-kb-inset/80'
              }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <TeamBadge shortName={firstTeam.shortName} size="md" />
              <div className="min-w-0">
                <p
                  className={`text-[11px] font-bold uppercase tracking-wider ${firstAccent.label}`}
                >
                  {firstTeam.shortName} • {firstRole}
                </p>
                <p className="truncate text-base font-bold text-kb-text sm:text-lg">
                  {firstTeam.name}
                </p>
              </div>
            </div>

            <div className="shrink-0 text-right">
              <p
                key={isFirstBatting ? `t1-${scoreTick}` : 't1-static'}
                className={`kb-display kb-tabular text-4xl font-extrabold leading-none text-kb-text sm:text-5xl ${isFirstBatting && scoreTick > 0 ? 'kb-score-flash' : ''
                  }`}
              >
                {firstScore}
              </p>
              <p className="kb-tabular mt-1 text-xs font-medium text-kb-text-muted">
                {firstOvers}
              </p>
            </div>
          </div>

          {/* Team 2 (2nd innings batting team) */}
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors sm:p-4 ${isSecondBatting
              ? `${secondAccent.border} bg-kb-inset`
              : 'border-kb-border bg-kb-inset/80'
              }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <TeamBadge shortName={secondTeam.shortName} size="md" />
              <div className="min-w-0">
                <p
                  className={`text-[11px] font-bold uppercase tracking-wider ${isSecondInnings || isCompleted ? secondAccent.label : 'text-kb-text-muted'
                    }`}
                >
                  {secondTeam.shortName} • {secondRole}
                </p>
                <p className="truncate text-base font-bold text-kb-text sm:text-lg">
                  {secondTeam.name}
                </p>
              </div>
            </div>

            <div className="shrink-0 text-right">
              <p
                key={isSecondBatting ? `t2-${scoreTick}` : 't2-static'}
                className={`kb-display kb-tabular text-4xl font-extrabold leading-none sm:text-5xl ${isSecondInnings || isCompleted ? 'text-kb-text' : 'text-kb-text-muted'
                  } ${isSecondBatting && scoreTick > 0 ? 'kb-score-flash' : ''}`}
              >
                {secondScore}
              </p>
              <p className="kb-tabular mt-1 text-xs font-medium text-kb-text-muted">
                {secondOvers}
              </p>
            </div>
          </div>
        </div>

        {/* Chase requirement / match result bar */}
        {chaseLine ? (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs sm:px-4 sm:text-sm ${isCompleted || match.resultSummary
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
              : 'border-kb-border bg-kb-inset text-kb-text'
              }`}
          >
            <span className="font-semibold">{chaseLine}</span>
            <div className="kb-tabular flex flex-wrap items-center gap-3 text-xs">
              <span>
                <span className="text-kb-text-muted">CRR </span>
                <strong className="text-kb-accent">{match.currentRunRate.toFixed(2)}</strong>
              </span>
              {hasChaseTarget ? (
                <span>
                  <span className="text-kb-text-muted">RRR </span>
                  <strong className="text-kb-australia">{reqRateDisplay}</strong>
                </span>
              ) : null}
              {targetRuns !== null ? (
                <span className="sm:hidden">
                  <span className="text-kb-text-muted">Target </span>
                  <strong className="text-kb-text">{targetRuns}</strong>
                </span>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Supporting stats row */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="kb-card-inset px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-kb-text-muted">
              {chaseLine ? 'Extras' : 'Current RR'}
            </p>
            <p className="kb-tabular mt-0.5 text-sm font-bold text-kb-text">
              {chaseLine ? match.extras : match.currentRunRate.toFixed(2)}
            </p>
          </div>

          <div className="kb-card-inset px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-kb-text-muted">
              {hasChaseTarget ? 'Wkts in Hand' : 'Innings / Cycle'}
            </p>
            <p className="kb-tabular mt-0.5 text-sm font-bold text-kb-text">
              {hasChaseTarget
                ? Math.max(0, 10 - match.wickets)
                : `Inn ${match.currentInningsNumber} • C${match.currentCycle}`}
            </p>
          </div>

          <div className="kb-card-inset px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-kb-text-muted">
              Last Batter
            </p>
            <p className="mt-0.5 truncate text-xs font-semibold text-kb-text sm:text-sm">
              {latestBall?.batterName || 'Awaiting ball'}
              {latestPlayerStats?.batter ? (
                <span className="kb-tabular ml-1.5 text-[11px] font-medium text-kb-accent">
                  {latestPlayerStats.batter.runs}({latestPlayerStats.batter.ballsFaced})
                </span>
              ) : null}
            </p>
          </div>

          <div className="kb-card-inset px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-kb-text-muted">
              Last Bowler
            </p>
            <p className="mt-0.5 truncate text-xs font-semibold text-kb-text sm:text-sm">
              {latestBall?.bowlerName || 'Awaiting ball'}
              {latestPlayerStats?.bowler ? (
                <span className="kb-tabular ml-1.5 text-[11px] font-medium text-kb-text-secondary">
                  {latestPlayerStats.bowler.wickets}/{latestPlayerStats.bowler.runsConceded}
                </span>
              ) : null}
            </p>
          </div>
        </div>
      </div>
    </SurfaceCard>
  );
}
