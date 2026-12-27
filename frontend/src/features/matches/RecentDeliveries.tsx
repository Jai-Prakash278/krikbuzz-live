import { useEffect, useMemo, useRef, useState } from 'react';
import { OutcomePill } from '../../components/common/OutcomePill';
import { SurfaceCard } from '../../components/common/SurfaceCard';
import type { BallRecord } from '../../types/match';

interface RecentDeliveriesProps {
  balls: readonly BallRecord[];
  maxItems?: number;
}

interface OverGroup {
  key: string;
  inningsNumber: number;
  overNumber: number;
  balls: BallRecord[];
}

export function RecentDeliveries({ balls, maxItems = 18 }: RecentDeliveriesProps) {
  const recent = useMemo(() => balls.slice(-maxItems), [balls, maxItems]);
  const lastSeq = recent[recent.length - 1]?.seq;
  const stripRef = useRef<HTMLDivElement | null>(null);
  const isNearEndRef = useRef(true);
  const [showJumpLatest, setShowJumpLatest] = useState(false);

  // Group deliveries strictly by (cycleNumber, inningsNumber, overNumber) in exact sequence order
  const groups = useMemo<OverGroup[]>(() => {
    const out: OverGroup[] = [];
    for (const ball of recent) {
      const key = `${ball.cycleNumber}-${ball.inningsNumber}-${ball.overNumber}`;
      const prev = out[out.length - 1];
      if (prev && prev.key === key) {
        prev.balls.push(ball);
      } else {
        out.push({
          key,
          inningsNumber: ball.inningsNumber,
          overNumber: ball.overNumber,
          balls: [ball],
        });
      }
    }
    return out;
  }, [recent]);

  const handleScroll = () => {
    const el = stripRef.current;
    if (!el) return;
    const distanceFromRight = el.scrollWidth - el.scrollLeft - el.clientWidth;
    const nearEnd = distanceFromRight < 48;
    isNearEndRef.current = nearEnd;
    setShowJumpLatest(!nearEnd && el.scrollWidth > el.clientWidth + 16);
  };

  useEffect(() => {
    const el = stripRef.current;
    if (el && isNearEndRef.current) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [recent.length, lastSeq]);

  const jumpToLatest = () => {
    const el = stripRef.current;
    if (!el) return;
    el.scrollLeft = el.scrollWidth;
    isNearEndRef.current = true;
    setShowJumpLatest(false);
  };

  return (
    <SurfaceCard className="px-4 py-3 sm:px-5">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-start">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-kb-text-muted">
              Recent Balls
            </span>
            {recent.length > 0 ? (
              <span className="text-[11px] text-kb-text-muted">(oldest → latest)</span>
            ) : null}
          </div>
          {showJumpLatest ? (
            <button
              type="button"
              onClick={jumpToLatest}
              className="rounded-md border border-kb-border bg-kb-elevated px-2 py-0.5 text-[11px] font-semibold text-kb-accent hover:border-kb-accent"
            >
              Latest →
            </button>
          ) : null}
        </div>

        {recent.length === 0 ? (
          <p className="text-xs text-kb-text-muted">No deliveries yet in this cycle.</p>
        ) : (
          <div
            ref={stripRef}
            onScroll={handleScroll}
            tabIndex={0}
            aria-label="Recent delivery outcomes grouped by over"
            className="kb-scrollbar-none flex items-center gap-3 overflow-x-auto rounded-md py-0.5"
          >
            {groups.map((group, groupIdx) => (
              <div
                key={group.key}
                className={`flex shrink-0 items-center gap-1.5 ${
                  groupIdx > 0 ? 'border-l border-kb-border pl-3' : ''
                }`}
              >
                <span className="kb-tabular mr-0.5 text-[10px] font-bold uppercase tracking-wide text-kb-text-muted">
                  Ov {group.overNumber + 1}
                </span>
                {group.balls.map((ball) => {
                  const isLatest = ball.seq === lastSeq;
                  return (
                    <div
                      key={`${ball.cycleNumber}-${ball.seq}`}
                      className={`flex flex-col items-center gap-0.5 ${
                        isLatest ? 'kb-ball-enter' : ''
                      }`}
                    >
                      <OutcomePill outcome={ball.outcome} size="sm" />
                      <span className="kb-tabular text-[10px] text-kb-text-muted">
                        {ball.overNumber}.{ball.deliveryInOver}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </SurfaceCard>
  );
}
