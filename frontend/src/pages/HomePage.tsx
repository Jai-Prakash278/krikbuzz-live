import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'antd';
import {
  Activity,
  MessageCircle,
  Radio,
  Sparkles,
  Target,
  TrendingUp,
  Trophy,
  WifiOff,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SurfaceCard } from '../components/common/SurfaceCard';
import { getTeamAccentClasses } from '../components/common/teamAccent';
import { ErrorState } from '../components/ErrorState';
import { AppLayout } from '../components/layout/AppLayout';
import { useAuth } from '../contexts/AuthContext';
import { normalizeApiError } from '../lib/apiError';
import { fetchInningsSummaries } from '../services/analyticsService';
import { fetchMatches } from '../services/matchesService';
import { fetchLeaderboard, fetchPredictionWindow } from '../services/predictionsService';
import type { MatchSummary } from '../types/match';
import { BALLS_PER_OVER } from '../utils/cricket';

const BUCKET_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '0-5', label: '0–5 runs' },
  { value: '6-10', label: '6–10 runs' },
  { value: '11+', label: '11+ runs' },
];

const FEATURE_CARDS = [
  {
    icon: Target,
    title: 'Predict the next over.',
    description: 'Test your cricket knowledge and earn points for accurate predictions.',
    iconClass: 'text-kb-accent',
    variant: 'default' as const,
  },
  {
    icon: Trophy,
    title: 'Climb the leaderboard.',
    description: 'Compete with other fans through prediction points.',
    iconClass: 'text-kb-australia',
    variant: 'default' as const,
  },
  {
    icon: MessageCircle,
    title: 'Share the moment.',
    description: 'Join the conversation with other cricket fans.',
    iconClass: 'text-kb-accent',
    variant: 'default' as const,
  },
  {
    icon: Activity,
    title: 'Follow every ball.',
    description: 'Stay updated with live scores and ball-by-ball match commentary.',
    iconClass: 'text-kb-accent',
    variant: 'default' as const,
  },
  {
    icon: Sparkles,
    title: 'Understand the game.',
    description:
      'Ask match questions and explore AI-powered cricket insights grounded in match data.',
    iconClass: 'text-kb-ai',
    variant: 'ai' as const,
  },
  {
    icon: TrendingUp,
    title: 'Go beyond the score.',
    description:
      'Compare innings, explore the Worm Chart and analyze player performances.',
    iconClass: 'text-kb-india',
    variant: 'default' as const,
  },
];

function useIsOnline(): boolean {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
      ? navigator.onLine
      : true,
  );

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return online;
}

function FeaturedMatchCard({
  match,
  isOnline,
}: {
  match: MatchSummary;
  isOnline: boolean;
}) {
  const isLive = match.status === 'LIVE';
  const isCompleted = match.status === 'COMPLETED';
  const isSecondInnings = match.currentInningsNumber === 2;
  const maxLegalBalls = Math.max(1, match.maxOvers) * BALLS_PER_OVER;

  // Read-only fetch of completed innings summaries when in 2nd innings or completed (0 AI calls)
  const summaryQuery = useQuery({
    queryKey: ['home-inn-summaries', match.id, match.currentCycle],
    queryFn: ({ signal }) => fetchInningsSummaries(match.id, match.currentCycle, signal),
    enabled: (isSecondInnings || isCompleted) && isOnline,
    staleTime: 60_000,
    retry: false,
  });

  const summaries = summaryQuery.data?.summaries ?? [];
  const inn1Summary = summaries.find((s) => s.inningsNumber === 1);
  const inn2Summary = summaries.find((s) => s.inningsNumber === 2);

  // Respect actual API team identity rather than assuming teamA always bats first
  const teamAIsFirstBatting =
    inn1Summary?.statsSnapshot.battingTeamShortName
      ? inn1Summary.statsSnapshot.battingTeamShortName === match.teamA.shortName
      : match.currentInningsNumber === 1
        ? match.battingTeamShortName === match.teamA.shortName
        : match.battingTeamShortName === match.teamB.shortName;

  const firstTeam = teamAIsFirstBatting ? match.teamA : match.teamB;
  const secondTeam = teamAIsFirstBatting ? match.teamB : match.teamA;
  const firstAccent = getTeamAccentClasses(firstTeam.shortName);
  const secondAccent = getTeamAccentClasses(secondTeam.shortName);

  // Never fabricate 1st innings score from `targetRuns - 1`
  const firstScore = isSecondInnings || isCompleted
    ? inn1Summary
      ? `${inn1Summary.statsSnapshot.totalRuns}/${inn1Summary.statsSnapshot.wickets}`
      : '—'
    : `${match.score}/${match.wickets}`;
  const firstOversLong = isSecondInnings || isCompleted
    ? inn1Summary
      ? `${inn1Summary.statsSnapshot.overs} ov`
      : '1st Inn'
    : `${match.overs} ov`;
  const firstOversShort = isSecondInnings || isCompleted
    ? inn1Summary
      ? `(${inn1Summary.statsSnapshot.overs})`
      : ''
    : `(${match.overs})`;

  const secondScore = isCompleted
    ? inn2Summary
      ? `${inn2Summary.statsSnapshot.totalRuns}/${inn2Summary.statsSnapshot.wickets}`
      : `${match.score}/${match.wickets}`
    : isSecondInnings
      ? `${match.score}/${match.wickets}`
      : '—';
  const secondOversLong = isCompleted
    ? inn2Summary
      ? `${inn2Summary.statsSnapshot.overs} ov`
      : `${match.overs} ov`
    : isSecondInnings
      ? `${match.overs} ov`
      : 'Yet to bat';
  const secondOversShort = isCompleted
    ? inn2Summary
      ? `(${inn2Summary.statsSnapshot.overs})`
      : `(${match.overs})`
    : isSecondInnings
      ? `(${match.overs})`
      : '';

  // Truthful chase math using integer legalBalls (never decimal overs!)
  const hasChaseTarget = isSecondInnings && !isCompleted && match.targetRuns !== null;
  const runsRemaining =
    hasChaseTarget && match.targetRuns !== null
      ? Math.max(0, match.targetRuns - match.score)
      : null;
  const ballsRemaining = hasChaseTarget
    ? Math.max(0, maxLegalBalls - match.legalBalls)
    : null;
  const isTargetReached =
    hasChaseTarget && match.targetRuns !== null && match.score >= match.targetRuns;
  const isAllOut = hasChaseTarget && match.wickets >= 10;

  let statusLine: string;
  if (match.resultSummary) {
    statusLine = match.resultSummary;
  } else if (isCompleted) {
    statusLine = 'Match completed';
  } else if (isTargetReached) {
    statusLine = `${secondTeam.name} reached the target`;
  } else if (isAllOut) {
    statusLine = `${secondTeam.name} all out`;
  } else if (hasChaseTarget && runsRemaining !== null && ballsRemaining !== null) {
    statusLine =
      ballsRemaining === 0
        ? `No balls remaining • ${secondTeam.name} need ${runsRemaining}`
        : `${secondTeam.name} need ${runsRemaining} run${runsRemaining === 1 ? '' : 's'} from ${ballsRemaining} ball${ballsRemaining === 1 ? '' : 's'}`;
  } else {
    statusLine = `${firstTeam.name} batting • Cycle ${match.currentCycle}`;
  }

  const reqRateDisplay =
    match.requiredRunRate !== null && Number.isFinite(match.requiredRunRate)
      ? match.requiredRunRate.toFixed(2)
      : '—';

  const firstRoleLabel = isCompleted
    ? '1st Inn'
    : !isSecondInnings
      ? 'Batting'
      : '1st Inn';
  const secondRoleLabel = isCompleted
    ? '2nd Inn'
    : isSecondInnings
      ? 'Batting'
      : 'Yet to bat';

  const matchHref = `/match/${encodeURIComponent(match.id)}`;

  return (
    <SurfaceCard className="flex flex-col gap-4 p-4 sm:p-5">
      {/* Top status bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            data-match-status={match.status}
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
              isLive && isOnline
                ? 'border border-emerald-500/45 bg-emerald-500/15 text-kb-accent'
                : isLive && !isOnline
                  ? 'border border-amber-500/45 bg-amber-500/15 text-amber-200'
                  : 'border border-kb-border bg-kb-elevated text-kb-text-secondary'
            }`}
          >
            {isLive && isOnline ? (
              <span
                className="kb-live-pulse h-1.5 w-1.5 rounded-full bg-kb-accent"
                aria-hidden="true"
              />
            ) : null}
            {isLive && !isOnline ? 'Last known • Offline' : match.status}
          </span>
          <span className="text-xs font-medium text-kb-text-secondary">
            {match.format} • Simulated Match
          </span>
        </div>

        <span className="kb-tabular hidden text-xs font-medium text-kb-text-muted sm:inline">
          {match.targetRuns !== null
            ? `Target ${match.targetRuns}`
            : `Innings ${match.currentInningsNumber}`}
        </span>
      </div>

      {/* Team score boxes — stacked on mobile, side-by-side on tablet/desktop */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border bg-kb-inset px-4 py-3.5 ${
            !isCompleted && !isSecondInnings ? firstAccent.border : 'border-kb-border'
          }`}
        >
          <div className="min-w-0">
            <p className={`text-[11px] font-bold uppercase tracking-wide ${firstAccent.label}`}>
              {firstTeam.shortName} • {firstRoleLabel}
            </p>
            <p className="mt-0.5 truncate text-base font-bold text-kb-text sm:text-lg">
              {firstTeam.name}
            </p>
          </div>
          <div className="kb-tabular shrink-0 text-right">
            <p className="kb-display text-3xl font-extrabold leading-none text-kb-text sm:text-[40px]">
              {firstScore}
            </p>
            <p className="mt-1 hidden text-[11px] text-kb-text-muted sm:block">
              {firstOversLong}
            </p>
            {firstOversShort ? (
              <p className="mt-0.5 text-xs text-kb-text-muted sm:hidden">{firstOversShort}</p>
            ) : null}
          </div>
        </div>

        <div
          className={`flex items-center justify-between gap-3 rounded-xl border bg-kb-inset px-4 py-3.5 ${
            !isCompleted && isSecondInnings ? secondAccent.border : 'border-kb-border'
          }`}
        >
          <div className="min-w-0">
            <p className={`text-[11px] font-bold uppercase tracking-wide ${secondAccent.label}`}>
              {secondTeam.shortName} • {secondRoleLabel}
            </p>
            <p className="mt-0.5 truncate text-base font-bold text-kb-text sm:text-lg">
              {secondTeam.name}
            </p>
          </div>
          <div className="kb-tabular shrink-0 text-right">
            <p className="kb-display text-3xl font-extrabold leading-none text-kb-text sm:text-[40px]">
              {secondScore}
            </p>
            <p className="mt-1 hidden text-[11px] text-kb-text-muted sm:block">
              {secondOversLong}
            </p>
            {secondOversShort ? (
              <p className="mt-0.5 text-xs text-kb-text-muted sm:hidden">{secondOversShort}</p>
            ) : null}
          </div>
        </div>
      </div>

      {/* Chase / status strip */}
      <div className="flex flex-col items-center justify-between gap-2 rounded-xl border border-kb-border bg-kb-inset px-4 py-3 text-center sm:flex-row sm:text-left">
        <p className="text-xs font-semibold text-kb-text sm:text-sm">{statusLine}</p>
        <div className="kb-tabular flex items-center gap-3 text-xs">
          <span className="text-kb-text-muted">
            CRR{' '}
            <strong className="text-kb-accent">
              {Number.isFinite(match.currentRunRate) ? match.currentRunRate.toFixed(2) : '—'}
            </strong>
          </span>
          {hasChaseTarget ? (
            <span className="text-kb-text-muted">
              RRR <strong className="text-kb-australia">{reqRateDisplay}</strong>
            </span>
          ) : (
            <span className="text-kb-text-muted">
              Extras <strong className="text-kb-text-secondary">{match.extras}</strong>
            </span>
          )}
        </div>
      </div>

      <Link to={matchHref} className="kb-btn kb-btn-primary h-11 w-full px-5 no-underline">
        Open Live Match Centre
      </Link>
    </SurfaceCard>
  );
}

function PredictionPreviewCard({
  match,
  isOnline,
}: {
  match: MatchSummary | undefined;
  isOnline: boolean;
}) {
  const matchId = match?.id ?? 'demo';
  const matchHref = `/match/${encodeURIComponent(matchId)}`;

  const isCompleted = match?.status === 'COMPLETED';
  const windowQuery = useQuery({
    queryKey: ['home-prediction-window', matchId],
    queryFn: () => fetchPredictionWindow(matchId),
    enabled: Boolean(match) && !isCompleted && isOnline,
    staleTime: 10_000,
    retry: false,
  });

  const win = windowQuery.data;
  const displayOver =
    !isCompleted && win && win.isOpen && win.over !== null ? win.over + 1 : null;
  const battingName = !match
    ? 'the batting team'
    : match.battingTeamShortName === match.teamA.shortName
      ? match.teamA.name
      : match.battingTeamShortName === match.teamB.shortName
        ? match.teamB.name
        : match.battingTeamShortName || 'the batting team';

  return (
    <SurfaceCard className="p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-bold text-kb-text">
          <Target className="h-4 w-4 text-kb-accent" aria-hidden="true" />
          <span>
            {isCompleted
              ? 'Predictions Closed'
              : displayOver !== null
                ? `Predict Over ${displayOver}`
                : 'Predict the Next Over'}
          </span>
        </h2>
        <span className="shrink-0 whitespace-nowrap rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-kb-accent">
          Points Only
        </span>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-kb-text-muted">
        {isCompleted
          ? 'This match is complete. Open the Match Centre for final results and the next live cycle. '
          : displayOver !== null
            ? `How many runs will ${battingName} score in Over ${displayOver}? `
            : 'Pick the runs bucket in the Match Centre before the over starts. '}
        Exact: +10 pts • Adjacent: +3 pts • Miss: 0 pts.
      </p>

      {/* Pure navigation preview (no preselected bucket, no submission on Home) */}
      <div className="mt-3 grid grid-cols-3 gap-2">
        {BUCKET_OPTIONS.map((opt) => (
          <Link
            key={opt.value}
            to={matchHref}
            aria-label={`Open Match Centre to predict ${opt.label}`}
            className="kb-tabular flex items-center justify-center rounded-lg border border-kb-border bg-kb-inset px-2 py-2.5 text-center text-xs font-bold text-kb-text-secondary no-underline transition-colors hover:border-kb-accent hover:text-kb-accent sm:text-sm"
          >
            {opt.label}
          </Link>
        ))}
      </div>
    </SurfaceCard>
  );
}

function LeaderboardPreviewCard({
  match,
  isOnline,
}: {
  match: MatchSummary | undefined;
  isOnline: boolean;
}) {
  const matchId = match?.id ?? 'demo';
  const matchHref = `/match/${encodeURIComponent(matchId)}`;

  const lbQuery = useQuery({
    queryKey: ['home-leaderboard', matchId],
    queryFn: () => fetchLeaderboard(matchId),
    enabled: Boolean(match) && isOnline,
    staleTime: 15_000,
    retry: false,
  });

  const entries = (lbQuery.data?.leaderboard ?? []).slice(0, 3);

  return (
    <SurfaceCard className="hidden p-4 sm:p-5 lg:block">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-bold text-kb-text">
          <Trophy className="h-4 w-4 text-kb-australia" aria-hidden="true" />
          Fan Leaderboard
        </h2>
        {match ? (
          <span className="shrink-0 whitespace-nowrap text-[11px] font-medium text-kb-text-muted">
            Cycle {match.currentCycle}
          </span>
        ) : null}
      </div>

      {lbQuery.isError ? (
        <div className="kb-card-inset px-3.5 py-4 text-center text-xs text-kb-text-muted">
          Leaderboard is temporarily unavailable.
        </div>
      ) : entries.length === 0 ? (
        <div className="kb-card-inset space-y-2 px-3.5 py-4 text-center">
          <p className="text-xs text-kb-text-muted">
            Be among the first fans to earn prediction points.
          </p>
          <Link
            to={matchHref}
            className="inline-block text-xs font-semibold text-kb-accent hover:underline"
          >
            Open Match Centre →
          </Link>
        </div>
      ) : (
        <ol className="space-y-2">
          {entries.map((entry) => {
            const isFirst = entry.rank === 1;
            return (
              <li
                key={entry.userId}
                className={`flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
                  isFirst
                    ? 'border-amber-400/40 bg-kb-inset'
                    : 'border-kb-border bg-kb-inset'
                }`}
              >
                <span className="truncate font-semibold text-kb-text">
                  <span className={isFirst ? 'text-kb-australia' : 'text-kb-text-muted'}>
                    {entry.rank}.
                  </span>{' '}
                  {entry.name}
                </span>
                <span className="kb-tabular shrink-0 font-bold text-kb-accent">
                  {entry.points.toLocaleString()} pts
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </SurfaceCard>
  );
}

export function HomePage() {
  const { isAuthenticated } = useAuth();
  const isOnline = useIsOnline();
  const [isSlowLoad, setIsSlowLoad] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['matches'],
    queryFn: fetchMatches,
    staleTime: 10_000,
    enabled: isOnline,
  });

  useEffect(() => {
    if (!isLoading) {
      setIsSlowLoad(false);
      return;
    }
    const timer = setTimeout(() => setIsSlowLoad(true), 3000);
    return () => clearTimeout(timer);
  }, [isLoading]);

  const matches = data?.matches ?? [];
  const primaryMatch = matches.find((m) => m.id === 'demo') ?? matches[0];
  const primaryHref = primaryMatch
    ? `/match/${encodeURIComponent(primaryMatch.id)}`
    : '/match/demo';

  return (
    <AppLayout>
      <div className="space-y-5 sm:space-y-7">
        {/* Hero Header */}
        <section
          aria-labelledby="hero-heading"
          className="flex flex-col justify-between gap-5 pt-1 lg:flex-row lg:items-center"
        >
          <div className="max-w-xl space-y-2">
            <h1
              id="hero-heading"
              className="kb-display text-4xl font-extrabold leading-[1.05] text-kb-text sm:text-5xl lg:text-[52px]"
            >
              Every ball. Every moment.
            </h1>
            <p className="text-sm leading-relaxed text-kb-text-muted sm:text-base">
              Experience live cricket with real-time scores, intelligent match insights and a
              community of passionate fans.
            </p>
          </div>

          <div className="hidden flex-wrap items-center gap-3 lg:flex">
            <Link to={primaryHref} className="kb-btn kb-btn-primary h-11 px-5 no-underline">
              Open Live Match Centre
            </Link>
            {!isAuthenticated ? (
              <Link to="/signup" className="kb-btn kb-btn-secondary h-11 px-5 no-underline">
                Create free account
              </Link>
            ) : null}
          </div>
        </section>

        {!isOnline ? (
          <div
            role="status"
            className="flex items-center gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-medium text-amber-200"
          >
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              You appear to be offline — live updates are unavailable. Showing last known match
              information where available.
            </span>
          </div>
        ) : null}

        {/* Main Live Grid: Featured Match (left ~60%) + Prediction & Leaderboard (right ~40%) */}
        <section
          aria-label="Live match and fan engagement"
          className="grid gap-4 lg:grid-cols-[minmax(0,1.48fr)_minmax(0,1fr)] lg:items-start"
        >
          <div className="min-w-0">
            {isLoading && !primaryMatch ? (
              <SurfaceCard
                className="space-y-3 p-5"
                role="status"
                aria-label="Loading matches"
              >
                <Skeleton active paragraph={{ rows: 5 }} />
                {isSlowLoad ? (
                  <p className="text-xs text-kb-text-muted">
                    Waking up the server — live match data will appear shortly.
                  </p>
                ) : null}
              </SurfaceCard>
            ) : isError && !primaryMatch ? (
              <ErrorState
                title="Unable to load matches"
                message={normalizeApiError(error, 'Could not retrieve live matches.').message}
                onRetry={() => void refetch()}
              />
            ) : !primaryMatch ? (
              <SurfaceCard className="flex flex-col items-center justify-center gap-2 p-10 text-center">
                <Radio className="h-8 w-8 text-kb-text-muted" aria-hidden="true" />
                <p className="text-sm font-semibold text-kb-text">
                  No matches are available right now.
                </p>
                <p className="text-xs text-kb-text-muted">
                  Please check back shortly or refresh the page.
                </p>
              </SurfaceCard>
            ) : (
              <FeaturedMatchCard match={primaryMatch} isOnline={isOnline} />
            )}
          </div>

          <div className="space-y-4">
            <PredictionPreviewCard match={primaryMatch} isOnline={isOnline} />
            <LeaderboardPreviewCard match={primaryMatch} isOnline={isOnline} />
          </div>
        </section>

        {/* 6-Card Feature Grid (desktop & tablet; hidden on compact mobile per Stitch reference) */}
        <section
          aria-label="Platform capabilities"
          className="hidden gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-3"
        >
          {FEATURE_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <SurfaceCard
                key={card.title}
                variant={card.variant}
                className="flex flex-col p-5"
              >
                <Icon className={`h-4.5 w-4.5 ${card.iconClass}`} aria-hidden="true" />
                <h3 className="mt-2.5 text-sm font-bold text-kb-text sm:text-[15px]">
                  {card.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-kb-text-muted">
                  {card.description}
                </p>
              </SurfaceCard>
            );
          })}
        </section>

        {/* Bottom CTA Banner */}
        <SurfaceCard className="flex flex-col items-start justify-between gap-4 p-5 sm:flex-row sm:items-center sm:px-7 sm:py-6">
          <div className="space-y-1">
            <h2 className="kb-display text-2xl font-extrabold text-kb-text sm:text-[26px]">
              Don&apos;t just watch the game. Be part of it.
            </h2>
            <p className="hidden text-xs text-kb-text-muted sm:block sm:text-sm">
              Make predictions, compete with other fans and explore intelligent cricket insights.
            </p>
          </div>

          <div className="flex w-full flex-wrap items-center gap-4 sm:w-auto">
            {isAuthenticated ? (
              <Link
                to={primaryHref}
                className="kb-btn kb-btn-primary h-11 w-full px-5 no-underline sm:w-auto"
              >
                Open Live Match Centre
              </Link>
            ) : (
              <>
                <Link
                  to="/signup"
                  className="kb-btn kb-btn-primary h-11 w-full px-5 no-underline sm:w-auto"
                >
                  Create free account
                </Link>
                <Link
                  to="/login"
                  className="hidden text-xs font-medium text-kb-text-secondary underline underline-offset-2 hover:text-kb-text sm:inline"
                >
                  Already have an account? Log in
                </Link>
              </>
            )}
          </div>
        </SurfaceCard>
      </div>
    </AppLayout>
  );
}
