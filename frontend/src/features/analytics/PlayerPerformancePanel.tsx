import { useQuery } from '@tanstack/react-query';
import { Alert, Button } from 'antd';
import { Search, Sparkles, UserRound } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ContentSourceBadge } from '../../components/common/ContentSourceBadge';
import { useAuth } from '../../contexts/AuthContext';
import { normalizeApiError } from '../../lib/apiError';
import {
  analyzePlayer,
  fetchMatchPlayers,
  fetchPlayerStats,
} from '../../services/analyticsService';
import type {
  InningsScope,
  PlayerAnalysisResponse,
} from '../../types/analytics';

interface PlayerPerformancePanelProps {
  matchId: string;
  cycleNumber: number;
  isHistorical: boolean;
  isOffline: boolean;
  reconnectTick: number;
  liveRefreshTick?: number;
}

const SCOPE_OPTIONS: Array<{ value: InningsScope; label: string }> = [
  { value: 'match', label: 'Full Match' },
  { value: '1', label: 'First Innings' },
  { value: '2', label: 'Second Innings' },
];

const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 429]);

function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  const status = normalizeApiError(error).statusCode;
  if (status !== null && NON_RETRYABLE_STATUSES.has(status)) return false;
  return true;
}

function formatRole(role: string): string {
  return role
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

function formatRate(value: number, denominator: number, decimals: number = 2): string {
  if (denominator <= 0 || !Number.isFinite(value)) return '—';
  return value.toFixed(decimals);
}

export function PlayerPerformancePanel({
  matchId,
  cycleNumber,
  isHistorical,
  isOffline,
  reconnectTick,
  liveRefreshTick = 0,
}: PlayerPerformancePanelProps) {
  const { token, isAuthenticated, handleUnauthorized } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [inningsScope, setInningsScope] = useState<InningsScope>('match');

  const [analysisResult, setAnalysisResult] = useState<PlayerAnalysisResponse | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  // Guard against out-of-order AI responses when player/cycle/scope changes mid-flight
  const requestGenRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const playersQuery = useQuery({
    queryKey: ['match-players', matchId],
    queryFn: ({ signal }) => fetchMatchPlayers(matchId, signal),
    staleTime: 5 * 60_000,
    retry: shouldRetry,
  });

  // Select first squad player cleanly once squads load
  useEffect(() => {
    if (selectedPlayerId) return;
    const first = playersQuery.data?.teams[0]?.players[0];
    if (first) {
      setSelectedPlayerId(first.id);
    }
  }, [playersQuery.data, selectedPlayerId]);

  const statsQuery = useQuery({
    queryKey: ['player-stats', matchId, cycleNumber, selectedPlayerId, inningsScope],
    queryFn: ({ signal }) =>
      fetchPlayerStats(matchId, selectedPlayerId!, cycleNumber, inningsScope, signal),
    enabled: Boolean(selectedPlayerId),
    staleTime: isHistorical ? 5 * 60_000 : 10_000,
    retry: shouldRetry,
  });

  // Refresh stats after reconnect or coalesced live tick (never auto-refetches per ball or calls AI)
  useEffect(() => {
    if (reconnectTick > 0 && selectedPlayerId && !isOffline) {
      void statsQuery.refetch();
    }
  }, [reconnectTick, isOffline, selectedPlayerId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (liveRefreshTick > 0 && !isHistorical && selectedPlayerId && !isOffline) {
      void statsQuery.refetch();
    }
  }, [liveRefreshTick, isHistorical, isOffline, selectedPlayerId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Clear incompatible analysis and cancel obsolete requests whenever selection identity changes
  useEffect(() => {
    requestGenRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setAnalysisResult(null);
    setAnalysisError(null);
    setIsAnalyzing(false);
  }, [matchId, cycleNumber, selectedPlayerId, inningsScope]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      requestGenRef.current += 1;
      abortControllerRef.current?.abort();
    };
  }, []);

  const filteredTeams = useMemo(() => {
    const teams = playersQuery.data?.teams ?? [];
    const term = searchQuery.trim().toLowerCase();
    if (!term) return teams;
    return teams
      .map((team) => ({
        ...team,
        players: team.players.filter(
          (p) =>
            p.name.toLowerCase().includes(term) ||
            team.shortName.toLowerCase().includes(term) ||
            team.name.toLowerCase().includes(term),
        ),
      }))
      .filter((team) => team.players.length > 0);
  }, [playersQuery.data, searchQuery]);

  const handleAnalyze = async () => {
    if (!selectedPlayerId) return;
    if (isOffline) {
      setAnalysisError('You are offline. Reconnect to run AI player analysis.');
      return;
    }
    if (!token || isAnalyzing) return;

    const myGen = requestGenRef.current + 1;
    requestGenRef.current = myGen;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setAnalysisError(null);
    setIsAnalyzing(true);
    try {
      const response = await analyzePlayer(
        matchId,
        selectedPlayerId,
        { cycleNumber, inningsScope },
        token,
        controller.signal,
      );
      if (requestGenRef.current !== myGen) return;
      setAnalysisResult(response);
    } catch (err: unknown) {
      if (requestGenRef.current !== myGen) return;
      if (err instanceof Error && err.name === 'CanceledError') return;
      const normalized = normalizeApiError(
        err,
        'Unable to generate player analysis right now.',
      );
      if (normalized.isUnauthorized) {
        handleUnauthorized();
      }
      setAnalysisError(normalized.message);
    } finally {
      if (requestGenRef.current === myGen) {
        setIsAnalyzing(false);
        abortControllerRef.current = null;
      }
    }
  };

  const stats = statsQuery.data;
  const analysisMatchesSelection =
    analysisResult !== null &&
    analysisResult.matchId === matchId &&
    analysisResult.cycleNumber === cycleNumber &&
    analysisResult.inningsScope === inningsScope &&
    analysisResult.stats.player.id === selectedPlayerId;
  const visibleAnalysis = analysisMatchesSelection ? analysisResult : null;
  const isAnalysisStale =
    visibleAnalysis !== null &&
    stats !== undefined &&
    stats.asOfSeq > visibleAnalysis.asOfSeq;

  return (
    <section aria-label="Player performance analysis" className="kb-card space-y-4 p-4">
      <div className="space-y-0.5">
        <h3 className="flex items-center gap-2 text-base font-bold text-[var(--kb-text)]">
          <UserRound className="h-4 w-4 text-[var(--kb-accent)]" aria-hidden="true" />
          Player Performance
        </h3>
        <p className="text-xs text-[var(--kb-text-muted)]">
          Verified batting and bowling statistics computed from persisted deliveries (Cycle {cycleNumber}).
        </p>
      </div>

      {/* Player & Scope Controls */}
      <div className="grid gap-2.5 sm:grid-cols-[1fr_1.4fr_auto]">
        <div className="relative">
          <label htmlFor="player-search-input" className="sr-only">
            Filter players by name or team
          </label>
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--kb-text-muted)]"
            aria-hidden="true"
          />
          <input
            id="player-search-input"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter player..."
            className="w-full rounded-lg border border-[var(--kb-border)] bg-[var(--kb-bg)] py-2 pl-8 pr-2.5 text-xs text-[var(--kb-text)] placeholder-slate-500 focus:border-[var(--kb-accent)]"
          />
        </div>

        <div>
          <label htmlFor="player-select" className="sr-only">
            Select player
          </label>
          <select
            id="player-select"
            value={selectedPlayerId ?? ''}
            onChange={(e) => setSelectedPlayerId(e.target.value || null)}
            disabled={playersQuery.isLoading || filteredTeams.length === 0}
            className="w-full rounded-lg border border-[var(--kb-border)] bg-[var(--kb-bg)] px-3 py-2 text-xs text-[var(--kb-text)] focus:border-[var(--kb-accent)] disabled:opacity-60"
          >
            {filteredTeams.length === 0 ? (
              <option value="">No matching players</option>
            ) : (
              filteredTeams.map((team) => (
                <optgroup key={team.id} label={`${team.name} (${team.shortName})`}>
                  {team.players.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {formatRole(p.role)}
                    </option>
                  ))}
                </optgroup>
              ))
            )}
          </select>
        </div>

        <div>
          <label htmlFor="player-scope-select" className="sr-only">
            Select innings scope
          </label>
          <select
            id="player-scope-select"
            value={inningsScope}
            onChange={(e) => setInningsScope(e.target.value as InningsScope)}
            className="w-full rounded-lg border border-[var(--kb-border)] bg-[var(--kb-bg)] px-3 py-2 text-xs text-[var(--kb-text)] focus:border-[var(--kb-accent)]"
          >
            {SCOPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {playersQuery.isError ? (
        <Alert
          type="error"
          showIcon
          title={normalizeApiError(playersQuery.error, 'Unable to load match squads.').message}
        />
      ) : null}

      {statsQuery.isLoading ? (
        <div role="status" className="kb-card-elevated p-4 text-xs text-[var(--kb-text-muted)]">
          Loading player statistics...
        </div>
      ) : statsQuery.isError ? (
        <Alert
          type="error"
          showIcon
          title={normalizeApiError(statsQuery.error, 'Unable to load player statistics.').message}
        />
      ) : stats ? (
        <div className="space-y-4">
          {/* Player Identity Banner */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--kb-border)] bg-[var(--kb-bg)] px-3 py-2.5">
            <div className="flex items-center gap-2.5">
              <div
                aria-hidden="true"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--kb-elevated)] text-xs font-bold text-slate-200 ring-1 ring-[var(--kb-border)]"
              >
                {stats.player.name
                  .split(' ')
                  .map((part) => part[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase()}
              </div>
              <div>
                <p className="text-sm font-bold text-[var(--kb-text)]">{stats.player.name}</p>
                <p className="text-[11px] text-[var(--kb-text-muted)]">
                  {stats.player.teamShortName} • {formatRole(stats.player.role)}
                </p>
              </div>
            </div>
            <span className="text-[11px] text-[var(--kb-text-muted)] tabular-nums">
              Seq #{stats.asOfSeq}
            </span>
          </div>

          {stats.insufficientData ? (
            <Alert
              type="info"
              showIcon
              title="No recorded batting or bowling activity for this player in the selected scope."
            />
          ) : stats.limitedSample ? (
            <Alert
              type="warning"
              showIcon
              title="Limited sample size (< 6 balls faced and < 6 legal balls bowled). Interpret rates cautiously."
            />
          ) : null}

          {/* Batting Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Batting
              </h4>
              <span className="text-[11px] text-[var(--kb-text-muted)]">
                {stats.batting.didNotBat
                  ? 'Did not bat'
                  : stats.batting.ballsFaced === 0
                    ? 'Wide-only appearance (0 balls faced)'
                    : stats.batting.isOut
                      ? 'Out'
                      : 'Not out'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <StatTile
                label="Runs"
                value={stats.batting.didNotBat ? '—' : String(stats.batting.runs)}
              />
              <StatTile
                label="Balls"
                value={stats.batting.didNotBat ? '—' : String(stats.batting.ballsFaced)}
              />
              <StatTile
                label="4s / 6s"
                value={
                  stats.batting.didNotBat
                    ? '—'
                    : `${stats.batting.fours} / ${stats.batting.sixes}`
                }
              />
              <StatTile
                label="Strike Rate"
                value={formatRate(stats.batting.strikeRate, stats.batting.ballsFaced)}
              />
              <StatTile
                label="Dot Balls"
                value={stats.batting.didNotBat ? '—' : String(stats.batting.dotBalls)}
              />
              <StatTile
                label="Dot %"
                value={
                  stats.batting.ballsFaced > 0
                    ? `${formatRate(stats.batting.dotBallPercentage, stats.batting.ballsFaced)}%`
                    : '—'
                }
              />
            </div>
          </div>

          {/* Bowling Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Bowling
              </h4>
              <span className="text-[11px] text-[var(--kb-text-muted)]">
                {stats.bowling.didNotBowl
                  ? 'Did not bowl'
                  : stats.bowling.legalBalls === 0
                    ? 'Illegal deliveries only (0.0 ov)'
                    : `${stats.bowling.overs} ov`}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <StatTile
                label="Overs"
                value={stats.bowling.didNotBowl ? '—' : stats.bowling.overs}
              />
              <StatTile
                label="Runs"
                value={stats.bowling.didNotBowl ? '—' : String(stats.bowling.runsConceded)}
              />
              <StatTile
                label="Wickets"
                value={stats.bowling.didNotBowl ? '—' : String(stats.bowling.wickets)}
              />
              <StatTile
                label="Economy"
                value={formatRate(stats.bowling.economy, stats.bowling.legalBalls)}
              />
              <StatTile
                label="Dots"
                value={stats.bowling.didNotBowl ? '—' : String(stats.bowling.dotBalls)}
              />
              <StatTile
                label="W / NB"
                value={
                  stats.bowling.didNotBowl
                    ? '—'
                    : `${stats.bowling.wides} / ${stats.bowling.noBalls}`
                }
              />
            </div>
          </div>

          {/* On-demand AI Analysis action */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--kb-border)] pt-3">
            <p className="text-[11px] text-[var(--kb-text-muted)]">
              On-demand only — max 3 requests / 60s across all players.
            </p>
            {isAuthenticated ? (
              <Button
                type="primary"
                size="small"
                loading={isAnalyzing}
                disabled={isOffline || isAnalyzing || stats.insufficientData}
                icon={<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void handleAnalyze()}
              >
                Analyze Player with AI
              </Button>
            ) : (
              <Link to={`/login?redirect=${encodeURIComponent(`/match/${matchId}`)}`}>
                <Button size="small">Log in to analyze with AI</Button>
              </Link>
            )}
          </div>

          {analysisError ? (
            <Alert type="error" showIcon title={analysisError} role="alert" />
          ) : null}

          {visibleAnalysis ? (
            <div className="kb-card-elevated space-y-3 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ContentSourceBadge
                  kind={visibleAnalysis.source === 'AI' ? 'AI_GENERATED' : 'DATA_ANALYSIS'}
                />
                <span className="text-[10px] text-[var(--kb-text-muted)] tabular-nums">
                  Cycle {visibleAnalysis.cycleNumber} •{' '}
                  {visibleAnalysis.inningsScope === 'match'
                    ? 'Full Match'
                    : `Innings ${visibleAnalysis.inningsScope}`}{' '}
                  • Seq #{visibleAnalysis.asOfSeq}
                </span>
              </div>

              {isAnalysisStale ? (
                <Alert
                  type="info"
                  showIcon
                  title={`This analysis reflects snapshot Seq #${visibleAnalysis.asOfSeq}; newer deliveries are available (Seq #${stats.asOfSeq}).`}
                />
              ) : null}

              <div className="grid gap-2.5 sm:grid-cols-2">
                <AnalysisBlock
                  title="Performance Overview"
                  body={visibleAnalysis.analysis.overview}
                />
                <AnalysisBlock
                  title="Strengths"
                  body={visibleAnalysis.analysis.strengths}
                />
                <AnalysisBlock
                  title="Match Impact"
                  body={visibleAnalysis.analysis.impact}
                />
                <AnalysisBlock
                  title="Areas for Improvement"
                  body={visibleAnalysis.analysis.areasForImprovement}
                />
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-[var(--kb-border)] bg-[var(--kb-bg)] px-2.5 py-2">
      <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--kb-text-muted)]">
        {label}
      </p>
      <p className="mt-0.5 text-sm font-bold tabular-nums text-[var(--kb-text)]">
        {value}
      </p>
    </div>
  );
}

function AnalysisBlock({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-lg border border-[var(--kb-border)] bg-[var(--kb-bg)] p-2.5">
      <h5 className="text-[11px] font-bold text-slate-200">{title}</h5>
      {/* Safe plain-text rendering only */}
      <p className="mt-1 text-xs leading-relaxed text-slate-300">{body}</p>
    </div>
  );
}
