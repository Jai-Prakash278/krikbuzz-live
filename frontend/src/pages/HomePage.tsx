import { useQuery } from '@tanstack/react-query';
import { Button, Skeleton } from 'antd';
import {
  ArrowRight,
  Brain,
  MessageSquareText,
  Radio,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorState } from '../components/ErrorState';
import { AppLayout } from '../components/layout/AppLayout';
import { normalizeApiError } from '../lib/apiError';
import { fetchMatches } from '../services/matchesService';
import type { MatchSummary } from '../types/match';

function MatchCard({ match }: { match: MatchSummary }) {
  const isLive = match.status === 'LIVE';
  const isFirstInnings = match.currentInningsNumber === 1;
  const battingTeam = isFirstInnings ? match.teamA : match.teamB;
  const bowlingTeam = isFirstInnings ? match.teamB : match.teamA;

  return (
    <article className="kb-card flex flex-col justify-between gap-4 p-4 transition-colors hover:border-emerald-500/50 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
              isLive
                ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40'
                : 'bg-slate-700/70 text-slate-300 ring-1 ring-slate-600'
            }`}
          >
            {isLive ? (
              <span
                className="kb-live-pulse h-1.5 w-1.5 rounded-full bg-emerald-400"
                aria-hidden="true"
              />
            ) : null}
            {match.status}
          </span>
          <span className="rounded-md bg-[var(--kb-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--kb-text-muted)]">
            {match.format} • Cycle {match.currentCycle}
          </span>
        </div>
        <span className="text-xs font-medium text-[var(--kb-text-muted)] tabular-nums">
          Innings {match.currentInningsNumber}
        </span>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-xs font-extrabold text-emerald-300 ring-1 ring-emerald-500/30">
              {battingTeam.shortName}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-[var(--kb-text)] sm:text-base">
                {battingTeam.name}
              </p>
              <p className="text-xs text-[var(--kb-text-muted)]">Batting</p>
            </div>
          </div>
          <div className="text-right tabular-nums">
            <p className="text-xl font-extrabold text-[var(--kb-text)] sm:text-2xl">
              {match.score}/{match.wickets}
            </p>
            <p className="text-xs font-medium text-[var(--kb-text-muted)]">
              ({match.overs} ov)
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[var(--kb-border)] pt-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--kb-elevated)] text-xs font-extrabold text-[var(--kb-text-muted)] ring-1 ring-[var(--kb-border)]">
              {bowlingTeam.shortName}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-200">
                {bowlingTeam.name}
              </p>
              <p className="text-xs text-[var(--kb-text-muted)]">Bowling</p>
            </div>
          </div>
          <div className="text-right text-xs text-[var(--kb-text-muted)] tabular-nums">
            <p>
              CRR <strong className="text-slate-200">{match.currentRunRate.toFixed(2)}</strong>
            </p>
            {match.targetRuns !== null ? (
              <p className="text-amber-300">Target {match.targetRuns}</p>
            ) : (
              <p>Seq #{match.latestSeq}</p>
            )}
          </div>
        </div>
      </div>

      {match.resultSummary ? (
        <p className="rounded-lg bg-[var(--kb-elevated)] px-3 py-2 text-xs font-medium text-emerald-300">
          {match.resultSummary}
        </p>
      ) : null}

      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="text-xs text-[var(--kb-text-muted)]">
          ID: <code className="text-slate-300">{match.id}</code>
        </span>
        <Link to={`/match/${encodeURIComponent(match.id)}`}>
          <Button
            type="primary"
            icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            iconPlacement="end"
          >
            View live match
          </Button>
        </Link>
      </div>
    </article>
  );
}

const FEATURES = [
  {
    icon: Radio,
    title: 'Real-time scoring',
    description: 'Native WebSocket updates with ordered replay recovery after disconnects.',
    accent: 'text-emerald-400 bg-emerald-500/15',
  },
  {
    icon: Trophy,
    title: 'Fan predictions',
    description: 'Call runs per over before lock and climb the live cycle leaderboard.',
    accent: 'text-amber-300 bg-amber-500/15',
  },
  {
    icon: Sparkles,
    title: 'AI commentary',
    description: 'Quota-aware batched Gemini commentary alongside verified match templates.',
    accent: 'text-violet-300 bg-violet-500/15',
  },
  {
    icon: Brain,
    title: 'Ask the Match',
    description: 'Grounded Q&A strictly backed by live PostgreSQL match statistics.',
    accent: 'text-sky-300 bg-sky-500/15',
  },
];

export function HomePage() {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['matches'],
    queryFn: fetchMatches,
    staleTime: 10_000,
  });

  const matches = data?.matches ?? [];
  const primaryMatch = matches.find((m) => m.id === 'demo') ?? matches[0];

  return (
    <AppLayout>
      <div className="space-y-6 sm:space-y-8">
        <section
          aria-labelledby="hero-heading"
          className="relative overflow-hidden rounded-2xl border border-[var(--kb-border)] bg-gradient-to-br from-[#0F1B30] via-[#151E2E] to-[#112224] p-5 sm:p-8"
        >
          <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl space-y-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
                <span
                  className="kb-live-pulse h-1.5 w-1.5 rounded-full bg-emerald-400"
                  aria-hidden="true"
                />
                Always-live T20 simulation
              </div>
              <h1
                id="hero-heading"
                className="text-3xl font-black tracking-tight text-[var(--kb-text)] sm:text-4xl lg:text-5xl"
              >
                Krikbuzz <span className="text-[var(--kb-accent)]">Live</span>
              </h1>
              <p className="text-lg font-semibold text-slate-200 sm:text-xl">
                Every ball. Every moment.
              </p>
              <p className="text-sm leading-relaxed text-[var(--kb-text-muted)] sm:text-base">
                Follow live ball-by-ball cricket, make over predictions, join moderated fan
                chat, and ask grounded AI questions powered by real match data.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link to={primaryMatch ? `/match/${encodeURIComponent(primaryMatch.id)}` : '/match/demo'}>
                <Button
                  type="primary"
                  size="large"
                  icon={<Radio className="h-4 w-4" aria-hidden="true" />}
                >
                  Open Live Match Centre
                </Button>
              </Link>
              <Link to="/signup">
                <Button size="large" icon={<MessageSquareText className="h-4 w-4" aria-hidden="true" />}>
                  Join as a fan
                </Button>
              </Link>
            </div>
          </div>
        </section>

        <section aria-labelledby="matches-heading" className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 id="matches-heading" className="text-lg font-bold text-[var(--kb-text)] sm:text-xl">
                Live &amp; Active Matches
              </h2>
              <p className="text-xs text-[var(--kb-text-muted)] sm:text-sm">
                Select a match to open the real-time scoreboard, commentary, and predictions.
              </p>
            </div>
            <Button size="small" onClick={() => void refetch()} loading={isLoading}>
              Refresh
            </Button>
          </div>

          {isLoading ? (
            <div className="grid gap-4 md:grid-cols-2" role="status" aria-label="Loading matches">
              <div className="kb-card p-5">
                <Skeleton active paragraph={{ rows: 4 }} />
              </div>
              <div className="kb-card hidden p-5 md:block">
                <Skeleton active paragraph={{ rows: 4 }} />
              </div>
            </div>
          ) : isError ? (
            <ErrorState
              title="Unable to load matches"
              message={normalizeApiError(error, 'Could not retrieve live matches.').message}
              onRetry={() => void refetch()}
            />
          ) : matches.length === 0 ? (
            <div className="kb-card flex flex-col items-center justify-center gap-2 p-8 text-center">
              <Radio className="h-8 w-8 text-[var(--kb-text-muted)]" aria-hidden="true" />
              <p className="text-sm font-semibold text-[var(--kb-text)]">
                No matches are available right now.
              </p>
              <p className="text-xs text-[var(--kb-text-muted)]">
                Please check back shortly or refresh the page.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {matches.map((match) => (
                <MatchCard key={match.id} match={match} />
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="features-heading" className="space-y-3">
          <h2 id="features-heading" className="text-base font-bold text-[var(--kb-text)] sm:text-lg">
            Match Centre Highlights
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <div key={feature.title} className="kb-card flex flex-col gap-2.5 p-4">
                  <span
                    className={`flex h-9 w-9 items-center justify-center rounded-lg ${feature.accent}`}
                  >
                    <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                  </span>
                  <h3 className="text-sm font-bold text-[var(--kb-text)]">{feature.title}</h3>
                  <p className="text-xs leading-relaxed text-[var(--kb-text-muted)]">
                    {feature.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </AppLayout>
  );
}
