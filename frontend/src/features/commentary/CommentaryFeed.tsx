import { Button } from 'antd';
import { FileText, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { OutcomePill } from '../../components/common/OutcomePill';
import type { BallRecord } from '../../types/match';
import { formatDisplayOverDelivery } from '../../utils/cricket';

interface CommentaryFeedProps {
  balls: readonly BallRecord[];
  isLoading?: boolean;
}

const INITIAL_VISIBLE = 30;
const LOAD_STEP = 30;

export function CommentaryFeed({ balls, isLoading = false }: CommentaryFeedProps) {
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE);

  // Newest deliveries first; bounded DOM rendering
  const orderedNewestFirst = [...balls].reverse();
  const visibleBalls = orderedNewestFirst.slice(0, visibleCount);
  const remaining = Math.max(0, orderedNewestFirst.length - visibleBalls.length);

  return (
    <section aria-label="Ball-by-ball commentary" className="kb-card p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-[var(--kb-text)]">
            Ball-by-Ball Commentary
          </h2>
          <p className="text-xs text-[var(--kb-text-muted)]">
            AI lines are marked in purple; template lines are deterministic match records.
          </p>
        </div>
        <span className="rounded-full bg-[var(--kb-elevated)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--kb-text-muted)] tabular-nums">
          {balls.length} balls (cycle)
        </span>
      </div>

      {isLoading ? (
        <div className="py-8 text-center text-sm text-[var(--kb-text-muted)]" role="status">
          Loading commentary...
        </div>
      ) : visibleBalls.length === 0 ? (
        <div className="kb-card-elevated py-8 text-center">
          <p className="text-sm font-medium text-slate-300">
            Waiting for the next delivery...
          </p>
          <p className="mt-1 text-xs text-[var(--kb-text-muted)]">
            Ball-by-ball updates will appear here automatically.
          </p>
        </div>
      ) : (
        <ol className="space-y-2.5">
          {visibleBalls.map((ball) => {
            const isAi = ball.commentarySource === 'AI';
            const rowAccent = ball.isWicket
              ? 'border-red-500/40 bg-red-500/5'
              : ball.outcome === 'SIX'
                ? 'border-violet-500/35 bg-violet-500/5'
                : ball.outcome === 'FOUR'
                  ? 'border-emerald-500/35 bg-emerald-500/5'
                  : 'border-[var(--kb-border)] bg-[var(--kb-elevated)]/60';

            return (
              <li
                key={`${ball.cycleNumber}-${ball.seq}`}
                className={`rounded-xl border p-3 transition-colors ${rowAccent}`}
              >
                <div className="flex items-start gap-3">
                  <div className="flex shrink-0 flex-col items-center gap-1 pt-0.5">
                    <span className="text-xs font-bold text-slate-200 tabular-nums">
                      {formatDisplayOverDelivery(ball.overNumber, ball.deliveryInOver)}
                    </span>
                    <OutcomePill outcome={ball.outcome} size="sm" />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-300">
                        {ball.bowlerName} to {ball.batterName}
                      </p>
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                            isAi
                              ? 'bg-violet-500/20 text-violet-300 ring-1 ring-violet-500/40'
                              : 'bg-slate-700/80 text-slate-300 ring-1 ring-slate-600'
                          }`}
                        >
                          {isAi ? (
                            <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                          ) : (
                            <FileText className="h-2.5 w-2.5" aria-hidden="true" />
                          )}
                          {isAi ? 'AI Commentary' : 'Template'}
                        </span>
                        <span className="text-xs font-bold text-[var(--kb-text)] tabular-nums">
                          {ball.scoreAfter}/{ball.wicketsAfter}
                        </span>
                      </div>
                    </div>

                    <p className="text-sm leading-relaxed text-slate-100">
                      {ball.commentary || `${ball.outcome} — score ${ball.scoreAfter}/${ball.wicketsAfter}.`}
                    </p>
                    <p className="text-[11px] text-slate-400 tabular-nums">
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
        <div className="mt-4 flex justify-center">
          <Button
            onClick={() => setVisibleCount((prev) => prev + LOAD_STEP)}
          >
            Show older deliveries ({remaining} more)
          </Button>
        </div>
      ) : null}
    </section>
  );
}
