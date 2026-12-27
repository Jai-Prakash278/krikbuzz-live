import { Button } from 'antd';
import { useMemo, useState } from 'react';
import { ContentSourceBadge } from '../../components/common/ContentSourceBadge';
import { OutcomePill } from '../../components/common/OutcomePill';
import { SurfaceCard } from '../../components/common/SurfaceCard';
import type { BallRecord } from '../../types/match';
import {
  formatDisplayOverDelivery,
  formatOversFromLegalBalls,
} from '../../utils/cricket';
import {
  buildCommentaryEntries,
  type CommentaryFilter,
} from './commentaryUtils';

interface CommentaryFeedProps {
  balls: readonly BallRecord[];
  isLoading?: boolean;
}

const INITIAL_VISIBLE = 30;
const LOAD_STEP = 30;

const FILTER_OPTIONS: ReadonlyArray<{ id: CommentaryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'boundaries', label: 'Boundaries' },
  { id: 'wickets', label: 'Wickets' },
];

export function CommentaryFeed({ balls, isLoading = false }: CommentaryFeedProps) {
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE);
  const [filter, setFilter] = useState<CommentaryFilter>('all');

  const { entries, totalMatching, remaining } = useMemo(
    () => buildCommentaryEntries(balls, filter, visibleCount),
    [balls, filter, visibleCount],
  );

  const showInitialLoading = isLoading && balls.length === 0;

  return (
    <SurfaceCard className="p-4 sm:p-5">
      <section aria-label="Ball-by-ball commentary" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-kb-text">Ball-by-Ball Commentary</h2>
            <p className="text-xs text-kb-text-muted">
              AI lines use purple badges; template lines are deterministic match records.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div
              role="group"
              aria-label="Filter commentary deliveries"
              className="inline-flex shrink-0 rounded-lg border border-kb-border bg-kb-inset p-0.5"
            >
              {FILTER_OPTIONS.map((opt) => {
                const active = filter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setFilter(opt.id);
                      setVisibleCount(INITIAL_VISIBLE);
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-kb-elevated text-kb-text'
                        : 'text-kb-text-muted hover:text-kb-text'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <span className="kb-tabular shrink-0 whitespace-nowrap rounded-full border border-kb-border bg-kb-elevated px-2.5 py-0.5 text-[11px] font-semibold text-kb-text-muted">
              {filter === 'all'
                ? `${balls.length} balls`
                : `${totalMatching} / ${balls.length}`}
            </span>
          </div>
        </div>

        {showInitialLoading ? (
          <div className="py-8 text-center text-sm text-kb-text-muted" role="status">
            Loading commentary...
          </div>
        ) : balls.length === 0 ? (
          <div className="kb-card-inset py-8 text-center">
            <p className="text-sm font-medium text-kb-text-secondary">
              Waiting for the next delivery...
            </p>
            <p className="mt-1 text-xs text-kb-text-muted">
              Ball-by-ball updates will appear here automatically.
            </p>
          </div>
        ) : entries.length === 0 ? (
          <div className="kb-card-inset space-y-2 py-8 text-center">
            <p className="text-sm font-medium text-kb-text-secondary">
              No {filter === 'boundaries' ? 'boundary' : 'wicket'} deliveries in loaded history.
            </p>
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="text-xs font-semibold text-kb-accent hover:underline"
            >
              Show all deliveries
            </button>
          </div>
        ) : (
          <ol className="space-y-2">
            {entries.map((entry) => {
              if (entry.kind === 'over_summary') {
                const { summary } = entry;
                const hasTotals = summary.runsInOver >= 0;
                const label = summary.isInningsEndMidOver
                  ? `End of Innings ${summary.inningsNumber}`
                  : `End of Over ${summary.displayOver}`;
                return (
                  <li
                    key={summary.key}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-kb-border bg-kb-inset px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold uppercase tracking-wider text-kb-accent">
                        {label}
                      </span>
                      {hasTotals ? (
                        <span className="kb-tabular text-kb-text-secondary">
                          {summary.runsInOver} run{summary.runsInOver === 1 ? '' : 's'} •{' '}
                          {summary.wicketsInOver} wkt{summary.wicketsInOver === 1 ? '' : 's'}
                          {summary.extrasInOver > 0 ? ` • ${summary.extrasInOver} ext` : ''}
                        </span>
                      ) : (
                        <span className="kb-tabular text-kb-text-muted">
                          {formatOversFromLegalBalls(summary.legalBallsAfter)} ov
                        </span>
                      )}
                    </div>
                    <span className="kb-tabular font-bold text-kb-text">
                      Inn {summary.inningsNumber} • {summary.scoreAfter}/{summary.wicketsAfter}
                    </span>
                  </li>
                );
              }

              const { ball } = entry;
              const isAi = ball.commentarySource === 'AI';
              const rowAccent = ball.isWicket
                ? 'border-red-500/40 bg-red-500/5'
                : ball.outcome === 'SIX'
                  ? 'border-sky-400/35 bg-sky-500/5'
                  : ball.outcome === 'FOUR'
                    ? 'border-emerald-500/35 bg-emerald-500/5'
                    : ball.outcome === 'WIDE' || ball.outcome === 'NO_BALL'
                      ? 'border-amber-500/35 bg-amber-500/5'
                      : 'border-kb-border bg-kb-elevated/55';

              return (
                <li
                  key={`${ball.cycleNumber}-${ball.seq}`}
                  className={`rounded-xl border p-3 transition-colors ${rowAccent} ${
                    isAi ? 'kb-ai-upgrade' : ''
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="flex shrink-0 flex-col items-center gap-1 pt-0.5">
                      <span className="kb-tabular text-xs font-bold text-kb-text-secondary">
                        {formatDisplayOverDelivery(ball.overNumber, ball.deliveryInOver)}
                      </span>
                      <OutcomePill outcome={ball.outcome} size="sm" />
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-kb-text-secondary">
                          {ball.bowlerName} to {ball.batterName}
                        </p>
                        <div className="flex items-center gap-2">
                          <ContentSourceBadge kind={isAi ? 'AI_GENERATED' : 'TEMPLATE'} />
                          <span className="kb-tabular text-xs font-bold text-kb-text">
                            {ball.scoreAfter}/{ball.wicketsAfter}
                          </span>
                        </div>
                      </div>

                      <p className="text-sm leading-relaxed text-kb-text">
                        {ball.commentary ||
                          `${ball.outcome} — score ${ball.scoreAfter}/${ball.wicketsAfter}.`}
                      </p>
                      <p className="kb-tabular text-[11px] text-kb-text-muted">
                        Inn {ball.inningsNumber} • Seq #{ball.seq}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {remaining > 0 ? (
          <div className="flex justify-center pt-1">
            <Button onClick={() => setVisibleCount((prev) => prev + LOAD_STEP)}>
              Load more deliveries ({remaining} more)
            </Button>
          </div>
        ) : null}
      </section>
    </SurfaceCard>
  );
}
