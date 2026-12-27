import { ChevronLeft, ChevronRight, TrendingUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { WormInnings, WormPoint } from '../../types/analytics';
import type { ConnectionStatus } from '../../types/realtime';
import {
  computeWormChartGeometry,
  type FlattenedWormDelivery,
  groupDeliveriesByCoordinate,
} from './wormChartReducer';

interface WormChartProps {
  cycleNumber: number;
  maxOvers: number;
  asOfSeq: number;
  innings: readonly WormInnings[];
  isHistorical: boolean;
  connectionStatus: ConnectionStatus;
  isLoading: boolean;
}

const SVG_WIDTH = 640;
const SVG_HEIGHT = 276;
const PAD_LEFT = 46;
const PAD_RIGHT = 18;
const PAD_TOP = 18;
const PAD_BOTTOM = 38;
const PLOT_W = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_H = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

function toOutcomeLabel(point: WormPoint): string {
  if (!point.outcome) return 'Start of innings';
  switch (point.outcome) {
    case 'DOT':
      return 'Dot ball';
    case 'SINGLE':
      return '1 run';
    case 'DOUBLE':
      return '2 runs';
    case 'TRIPLE':
      return '3 runs';
    case 'FOUR':
      return 'Four (4)';
    case 'SIX':
      return 'Six (6)';
    case 'WICKET':
      return 'Wicket';
    case 'WIDE':
      return 'Wide (+1 extra)';
    case 'NO_BALL':
      return 'No-ball (+1 extra)';
    default:
      return point.outcome;
  }
}

export function WormChart({
  cycleNumber,
  maxOvers,
  asOfSeq,
  innings,
  isHistorical,
  connectionStatus,
  isLoading,
}: WormChartProps) {
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null);

  const geometry = useMemo(
    () => computeWormChartGeometry(maxOvers, innings),
    [maxOvers, innings],
  );

  const xFor = (legalBalls: number): number => {
    const ratio = geometry.maxLegalBalls > 0 ? legalBalls / geometry.maxLegalBalls : 0;
    const clamped = Math.max(0, Math.min(1, ratio));
    return Number((PAD_LEFT + clamped * PLOT_W).toFixed(2));
  };

  const yFor = (runs: number): number => {
    const ratio = geometry.maxRuns > 0 ? runs / geometry.maxRuns : 0;
    const clamped = Math.max(0, Math.min(1, ratio));
    return Number((PAD_TOP + PLOT_H - clamped * PLOT_H).toFixed(2));
  };

  const allDeliveries = useMemo<FlattenedWormDelivery[]>(() => {
    const list: FlattenedWormDelivery[] = [];
    for (const inn of innings) {
      for (const p of inn.points) {
        if (p.seq !== null) {
          list.push({
            inningsNumber: inn.inningsNumber,
            teamShortName: inn.battingTeamShortName,
            point: p,
          });
        }
      }
    }
    return list.sort((a, b) => (a.point.seq ?? 0) - (b.point.seq ?? 0));
  }, [innings]);

  const selectedDelivery = useMemo<FlattenedWormDelivery | null>(() => {
    if (allDeliveries.length === 0) return null;
    if (selectedSeq !== null) {
      const found = allDeliveries.find((d) => d.point.seq === selectedSeq);
      if (found) return found;
    }
    return allDeliveries[allDeliveries.length - 1];
  }, [allDeliveries, selectedSeq]);

  const selectedIdx = selectedDelivery
    ? allDeliveries.findIndex((d) => d.point.seq === selectedDelivery.point.seq)
    : -1;

  const overlappingDeliveries = useMemo(() => {
    if (!selectedDelivery) return [];
    return groupDeliveriesByCoordinate(
      allDeliveries,
      selectedDelivery.inningsNumber,
      selectedDelivery.point.legalBalls,
      selectedDelivery.point.runs,
    );
  }, [allDeliveries, selectedDelivery]);

  const stepSelection = (delta: number) => {
    if (allDeliveries.length === 0) return;
    const nextIdx = Math.max(0, Math.min(allDeliveries.length - 1, selectedIdx + delta));
    const target = allDeliveries[nextIdx];
    if (target.point.seq !== null) {
      setSelectedSeq(target.point.seq);
    }
  };

  const summaryText = useMemo(() => {
    if (innings.length === 0) return 'No innings data available for this cycle.';
    return innings
      .map(
        (inn) =>
          `Innings ${inn.inningsNumber}: ${inn.battingTeamShortName} ${inn.score}/${inn.wickets} in ${inn.overs} overs (${inn.status === 'COMPLETED' ? 'completed' : 'in progress'})`,
      )
      .join('. ');
  }, [innings]);

  const statusBadge = isHistorical
    ? { label: 'Historical', className: 'bg-slate-700/80 text-slate-200 ring-1 ring-slate-600' }
    : connectionStatus === 'offline'
      ? { label: 'Offline • Last known', className: 'bg-red-500/15 text-red-200 ring-1 ring-red-500/35' }
      : connectionStatus === 'stale'
        ? { label: 'Stale', className: 'bg-amber-500/15 text-amber-200 ring-1 ring-amber-500/35' }
        : connectionStatus === 'reconnecting' || connectionStatus === 'connecting'
          ? { label: 'Syncing', className: 'bg-amber-500/15 text-amber-200 ring-1 ring-amber-500/35' }
          : { label: 'Live', className: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40' };

  return (
    <section aria-label="Match progression worm chart" className="kb-card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="flex items-center gap-2 text-base font-bold text-[var(--kb-text)]">
            <TrendingUp className="h-4 w-4 text-[var(--kb-accent)]" aria-hidden="true" />
            Match Progression
          </h3>
          <p className="text-xs text-[var(--kb-text-muted)]">
            Cumulative runs by legal deliveries • Cycle {cycleNumber}
            {asOfSeq > 0 ? ` • Seq #${asOfSeq}` : ''}
          </p>
        </div>
        <span
          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${statusBadge.className}`}
        >
          {statusBadge.label}
        </span>
      </div>

      {/* Team Legend (line style + color so not color-only) */}
      {innings.length > 0 ? (
        <div className="flex flex-wrap gap-3 text-xs text-slate-300">
          {innings.map((inn) => {
            const isFirst = inn.inningsNumber === 1;
            return (
              <div key={inn.inningsNumber} className="inline-flex items-center gap-1.5 tabular-nums">
                <svg width="22" height="8" aria-hidden="true">
                  <line
                    x1="0"
                    y1="4"
                    x2="22"
                    y2="4"
                    stroke={isFirst ? '#22c55e' : '#38bdf8'}
                    strokeWidth="2.5"
                    strokeDasharray={isFirst ? undefined : '4 3'}
                  />
                </svg>
                <span className="font-semibold text-[var(--kb-text)]">
                  Inn {inn.inningsNumber}: {inn.battingTeamShortName}
                </span>
                <span className="text-[var(--kb-text-muted)]">
                  {inn.score}/{inn.wickets} ({inn.overs})
                </span>
              </div>
            );
          })}
          <div className="inline-flex items-center gap-1.5 text-[var(--kb-text-muted)]">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full border-2 border-[#ef4444] bg-[#0b1120]"
              aria-hidden="true"
            />
            <span>Wicket</span>
          </div>
        </div>
      ) : null}

      {isLoading && innings.length === 0 ? (
        <div
          role="status"
          className="kb-card-elevated flex h-56 items-center justify-center text-xs text-[var(--kb-text-muted)]"
        >
          Loading match progression...
        </div>
      ) : innings.length === 0 ? (
        <div className="kb-card-elevated flex h-44 items-center justify-center text-xs text-[var(--kb-text-muted)]">
          No progression data recorded for Cycle {cycleNumber} yet.
        </div>
      ) : (
        <div className="space-y-3">
          {/* Screen-reader textual chart summary */}
          <p className="sr-only">{summaryText}</p>

          <div
            role="region"
            tabIndex={0}
            aria-label={`Worm chart for cycle ${cycleNumber}. Use Left and Right arrow keys to inspect deliveries.`}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                stepSelection(-1);
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                stepSelection(1);
              } else if (e.key === 'Home' && allDeliveries.length > 0 && allDeliveries[0].point.seq !== null) {
                e.preventDefault();
                setSelectedSeq(allDeliveries[0].point.seq);
              } else if (
                e.key === 'End' &&
                allDeliveries.length > 0 &&
                allDeliveries[allDeliveries.length - 1].point.seq !== null
              ) {
                e.preventDefault();
                setSelectedSeq(allDeliveries[allDeliveries.length - 1].point.seq);
              }
            }}
            className="overflow-hidden rounded-xl border border-[var(--kb-border)] bg-[var(--kb-bg)] p-2 focus:border-[var(--kb-accent)]"
          >
            <svg
              viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
              className="h-auto w-full select-none"
              role="img"
              aria-labelledby="worm-chart-title worm-chart-desc"
            >
              <title id="worm-chart-title">
                Match Progression Worm Chart — Cycle {cycleNumber}
              </title>
              <desc id="worm-chart-desc">{summaryText}</desc>

              {/* Horizontal grid lines & Y axis labels */}
              {geometry.yTicks.map((val) => {
                const y = yFor(val);
                return (
                  <g key={`y-${val}`}>
                    <line
                      x1={PAD_LEFT}
                      y1={y}
                      x2={SVG_WIDTH - PAD_RIGHT}
                      y2={y}
                      stroke="#1e293b"
                      strokeWidth="1"
                    />
                    <text
                      x={PAD_LEFT - 8}
                      y={y + 4}
                      textAnchor="end"
                      fill="#94a3b8"
                      fontSize="11"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {/* Vertical grid lines & X axis over labels */}
              {geometry.xTicks.map((tick) => {
                const x = xFor(tick.legalBalls);
                return (
                  <g key={`x-${tick.legalBalls}`}>
                    <line
                      x1={x}
                      y1={PAD_TOP}
                      x2={x}
                      y2={PAD_TOP + PLOT_H}
                      stroke="#1e293b"
                      strokeWidth="1"
                    />
                    <text
                      x={x}
                      y={PAD_TOP + PLOT_H + 17}
                      textAnchor="middle"
                      fill="#94a3b8"
                      fontSize="11"
                    >
                      {tick.label}
                    </text>
                  </g>
                );
              })}

              <text
                x={PAD_LEFT + PLOT_W / 2}
                y={SVG_HEIGHT - 4}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="11"
              >
                Overs
              </text>

              {/* Crisp straight polylines (never smoothed, never padded beyond last delivery) */}
              {innings.map((inn) => {
                const isFirst = inn.inningsNumber === 1;
                const polylinePoints = inn.points
                  .map((p) => `${xFor(p.legalBalls)},${yFor(p.runs)}`)
                  .join(' ');
                return (
                  <polyline
                    key={`line-${inn.inningsNumber}`}
                    fill="none"
                    stroke={isFirst ? '#22c55e' : '#38bdf8'}
                    strokeWidth="2.4"
                    strokeLinejoin="miter"
                    strokeDasharray={isFirst ? undefined : '6 4'}
                    points={polylinePoints}
                  />
                );
              })}

              {/* Interactive delivery hit points & wicket markers */}
              {allDeliveries.map((d) => {
                const cx = xFor(d.point.legalBalls);
                const cy = yFor(d.point.runs);
                const isSelected = selectedDelivery?.point.seq === d.point.seq;
                const isFirst = d.inningsNumber === 1;
                const lineColor = isFirst ? '#22c55e' : '#38bdf8';

                return (
                  <g
                    key={`pt-${d.point.seq}`}
                    className="cursor-pointer"
                    onMouseEnter={() => {
                      if (d.point.seq !== null) setSelectedSeq(d.point.seq);
                    }}
                    onClick={() => {
                      if (d.point.seq !== null) setSelectedSeq(d.point.seq);
                    }}
                  >
                    {/* Generous invisible pointer/touch hit target */}
                    <circle cx={cx} cy={cy} r="9" fill="transparent" />
                    {d.point.isWicket ? (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isSelected ? 5.5 : 4.2}
                        fill="#0b1120"
                        stroke="#ef4444"
                        strokeWidth={isSelected ? 2.6 : 2}
                      />
                    ) : isSelected ? (
                      <circle
                        cx={cx}
                        cy={cy}
                        r="4.8"
                        fill={lineColor}
                        stroke="#f8fafc"
                        strokeWidth="1.8"
                      />
                    ) : null}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Accessible Delivery Inspector + keyboard stepper */}
          {selectedDelivery ? (
            <div className="kb-card-elevated space-y-2 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-[var(--kb-text)]">
                    Inn {selectedDelivery.inningsNumber} • {selectedDelivery.teamShortName}
                  </span>
                  <span className="tabular-nums text-slate-300">
                    {selectedDelivery.point.overs} ov • {selectedDelivery.point.runs}/
                    {selectedDelivery.point.wickets}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      selectedDelivery.point.isWicket
                        ? 'bg-red-500/20 text-red-300 ring-1 ring-red-500/40'
                        : selectedDelivery.point.isLegal === false
                          ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/40'
                          : 'bg-slate-700/80 text-slate-200'
                    }`}
                  >
                    {toOutcomeLabel(selectedDelivery.point)}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Previous delivery"
                    disabled={selectedIdx <= 0}
                    onClick={() => stepSelection(-1)}
                    className="rounded-md border border-[var(--kb-border)] bg-[var(--kb-bg)] p-1 text-slate-200 hover:border-[var(--kb-accent)] disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <span className="px-1.5 text-[10px] text-[var(--kb-text-muted)] tabular-nums">
                    Seq #{selectedDelivery.point.seq}
                  </span>
                  <button
                    type="button"
                    aria-label="Next delivery"
                    disabled={selectedIdx >= allDeliveries.length - 1}
                    onClick={() => stepSelection(1)}
                    className="rounded-md border border-[var(--kb-border)] bg-[var(--kb-bg)] p-1 text-slate-200 hover:border-[var(--kb-accent)] disabled:opacity-40"
                  >
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <p className="text-slate-300">
                {selectedDelivery.point.batterName ?? 'Batter'} vs{' '}
                {selectedDelivery.point.bowlerName ?? 'Bowler'}
                {selectedDelivery.point.isWicket ? ' — Wicket fell on this delivery.' : ''}
              </p>

              {/* Overlapping deliveries selector when illegal balls or wickets share coordinates */}
              {overlappingDeliveries.length > 1 ? (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px]">
                  <span className="text-[var(--kb-text-muted)]">
                    {overlappingDeliveries.length} deliveries at this coordinate:
                  </span>
                  {overlappingDeliveries.map((item) => (
                    <button
                      key={`ov-${item.point.seq}`}
                      type="button"
                      onClick={() => {
                        if (item.point.seq !== null) setSelectedSeq(item.point.seq);
                      }}
                      className={`rounded-full px-2 py-0.5 tabular-nums ${
                        item.point.seq === selectedDelivery.point.seq
                          ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                          : 'bg-[var(--kb-bg)] text-slate-300 ring-1 ring-[var(--kb-border)]'
                      }`}
                    >
                      #{item.point.seq} {toOutcomeLabel(item.point)}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-[var(--kb-text-muted)]">
              Waiting for the first delivery of Cycle {cycleNumber}.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
