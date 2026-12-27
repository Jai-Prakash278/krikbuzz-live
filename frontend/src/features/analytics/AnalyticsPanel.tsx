import { Alert, Button } from 'antd';
import { BarChart3, ChevronLeft, ChevronRight, Radio } from 'lucide-react';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { normalizeApiError } from '../../lib/apiError';
import { fetchWormChart } from '../../services/analyticsService';
import type { BallRecord, MatchSummary } from '../../types/match';
import type {
  ConnectionStatus,
  InningsSummaryWsEvent,
} from '../../types/realtime';
import { InningsSummaryPanel } from './InningsSummaryPanel';
import { PlayerPerformancePanel } from './PlayerPerformancePanel';
import { WormChart } from './WormChart';
import {
  extractWormTeamMeta,
  initialWormChartState,
  wormChartReducer,
} from './wormChartReducer';

interface AnalyticsPanelProps {
  match: MatchSummary;
  latestBall: BallRecord | null;
  connectionStatus: ConnectionStatus;
  isOffline: boolean;
  reconnectTick: number;
  latestSummaryEvent: InningsSummaryWsEvent | null;
}

export function AnalyticsPanel({
  match,
  latestBall,
  connectionStatus,
  isOffline,
  reconnectTick,
  latestSummaryEvent,
}: AnalyticsPanelProps) {
  // `null` means Live mode (always tracks match.currentCycle); integer pins historical cycle
  const [selectedHistoricalCycle, setSelectedHistoricalCycle] = useState<number | null>(null);
  const isHistorical = selectedHistoricalCycle !== null;
  const activeCycle = selectedHistoricalCycle ?? match.currentCycle;

  const [wormState, dispatchWorm] = useReducer(wormChartReducer, initialWormChartState);
  const [wormError, setWormError] = useState<string | null>(null);
  const [resyncTick, setResyncTick] = useState(0);
  const [liveStatsTick, setLiveStatsTick] = useState(0);
  const lastStatsRefreshMsRef = useRef<number>(0);

  const teamMeta = extractWormTeamMeta(match);
  const teamMetaRef = useRef(teamMeta);
  teamMetaRef.current = teamMeta;
  const activeLoadIdRef = useRef(0);

  const loadWormSnapshot = useCallback(
    async (cycleToLoad: number, signal?: AbortSignal) => {
      const loadId = activeLoadIdRef.current + 1;
      activeLoadIdRef.current = loadId;
      setWormError(null);
      dispatchWorm({
        type: 'START_LOAD',
        matchId: match.id,
        cycleNumber: cycleToLoad,
        maxOvers: teamMetaRef.current.maxOvers,
      });

      try {
        const snapshot = await fetchWormChart(match.id, cycleToLoad, signal);
        if (activeLoadIdRef.current !== loadId) return;
        dispatchWorm({
          type: 'APPLY_REST_SNAPSHOT',
          snapshot,
          teamMeta: teamMetaRef.current,
        });
      } catch (err: unknown) {
        if (activeLoadIdRef.current !== loadId) return;
        if (err instanceof Error && err.name === 'CanceledError') return;
        dispatchWorm({ type: 'LOAD_ERROR' });
        const normalized = normalizeApiError(
          err,
          'Unable to load match progression chart.',
        );
        setWormError(normalized.message);
      }
    },
    [match.id],
  );

  // Load initial snapshot when match, activeCycle, reconnect, or overflow resync fires
  useEffect(() => {
    const controller = new AbortController();
    void loadWormSnapshot(activeCycle, controller.signal);
    return () => {
      controller.abort();
    };
  }, [match.id, activeCycle, reconnectTick, resyncTick, loadWormSnapshot]);

  // If live buffer overflowed during a slow REST load, trigger a fresh snapshot
  useEffect(() => {
    if (wormState.needsResync && !isOffline) {
      dispatchWorm({ type: 'CLEAR_NEEDS_RESYNC' });
      setResyncTick((t) => t + 1);
    }
  }, [wormState.needsResync, isOffline]);

  // Feed matching live balls ONLY in Live mode (never mutate explicitly selected historical cycle)
  useEffect(() => {
    if (!latestBall || isHistorical) return;
    if (latestBall.matchId !== match.id || latestBall.cycleNumber !== activeCycle) {
      return;
    }
    dispatchWorm({
      type: 'APPLY_LIVE_BALL',
      ball: latestBall,
      teamMeta: teamMetaRef.current,
    });
    // Coalesced refresh: keep live player stats fresh at most once every 10s (no per-ball storm)
    const now = Date.now();
    if (!isOffline && now - lastStatsRefreshMsRef.current >= 10_000) {
      lastStatsRefreshMsRef.current = now;
      setLiveStatsTick((t) => t + 1);
    }
  }, [latestBall, isHistorical, isOffline, match.id, activeCycle]);

  const canGoPrevCycle = activeCycle > 1;
  const canGoNextCycle = isHistorical && activeCycle < match.currentCycle;

  return (
    <div className="space-y-4">
      {/* Header & Bounded Cycle Selector */}
      <div className="kb-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="space-y-0.5">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--kb-text)]">
            <BarChart3 className="h-4 w-4 text-[var(--kb-accent)]" aria-hidden="true" />
            Match Analytics
          </h2>
          <p className="text-xs text-[var(--kb-text-muted)]">
            {isHistorical
              ? `Viewing historical Cycle ${activeCycle} — not the current live match.`
              : `Tracking live Cycle ${match.currentCycle} in real time.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Match cycle selector">
          <Button
            size="small"
            icon={<ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />}
            disabled={!canGoPrevCycle}
            aria-label="Previous cycle"
            onClick={() => setSelectedHistoricalCycle(Math.max(1, activeCycle - 1))}
          />
          <span className="min-w-[4.5rem] text-center text-xs font-semibold tabular-nums text-[var(--kb-text)]">
            Cycle {activeCycle}
          </span>
          <Button
            size="small"
            icon={<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
            disabled={!canGoNextCycle}
            aria-label="Next cycle"
            onClick={() => {
              const next = activeCycle + 1;
              if (next >= match.currentCycle) {
                setSelectedHistoricalCycle(null);
              } else {
                setSelectedHistoricalCycle(next);
              }
            }}
          />
          <Button
            size="small"
            type={!isHistorical ? 'primary' : 'default'}
            icon={<Radio className="h-3 w-3" aria-hidden="true" />}
            onClick={() => setSelectedHistoricalCycle(null)}
          >
            Live Match
          </Button>
        </div>
      </div>

      {isOffline ? (
        <Alert
          type="warning"
          showIcon
          title="You are offline. Last known analytics data is shown; AI actions are paused until reconnection."
          role="status"
        />
      ) : null}

      {wormError ? (
        <Alert
          type="error"
          showIcon
          title={wormError}
          action={
            <Button size="small" onClick={() => setResyncTick((t) => t + 1)}>
              Retry
            </Button>
          }
        />
      ) : null}

      <WormChart
        cycleNumber={wormState.cycleNumber ?? activeCycle}
        maxOvers={wormState.maxOvers}
        asOfSeq={wormState.asOfSeq}
        innings={wormState.innings}
        isHistorical={isHistorical}
        connectionStatus={connectionStatus}
        isLoading={wormState.isLoading}
      />

      <InningsSummaryPanel
        matchId={match.id}
        cycleNumber={activeCycle}
        isHistorical={isHistorical}
        isOffline={isOffline}
        reconnectTick={reconnectTick}
        latestSummaryEvent={latestSummaryEvent}
      />

      <PlayerPerformancePanel
        matchId={match.id}
        cycleNumber={activeCycle}
        isHistorical={isHistorical}
        isOffline={isOffline}
        reconnectTick={reconnectTick}
        liveRefreshTick={liveStatsTick}
      />
    </div>
  );
}

export default AnalyticsPanel;
