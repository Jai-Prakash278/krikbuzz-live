import { useEffect, useRef } from 'react';
import { OutcomePill } from '../../components/common/OutcomePill';
import type { BallRecord } from '../../types/match';

interface RecentDeliveriesProps {
  balls: readonly BallRecord[];
  maxItems?: number;
}

export function RecentDeliveries({ balls, maxItems = 12 }: RecentDeliveriesProps) {
  const recent = balls.slice(-maxItems);
  const lastSeq = recent[recent.length - 1]?.seq;
  const stripRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = stripRef.current;
    if (el) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [recent.length, lastSeq]);

  return (
    <section
      aria-label="Recent deliveries"
      className="kb-card flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
    >
      <div className="flex shrink-0 items-center gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-[var(--kb-text-muted)]">
          Recent Balls
        </span>
        {recent.length > 0 ? (
          <span className="text-[11px] text-slate-400">
            (oldest → latest)
          </span>
        ) : null}
      </div>

      {recent.length === 0 ? (
        <p className="text-xs text-[var(--kb-text-muted)]">
          No deliveries yet in this cycle.
        </p>
      ) : (
        <div
          ref={stripRef}
          tabIndex={0}
          aria-label="Recent delivery outcomes"
          className="kb-scrollbar-none flex items-center gap-1.5 overflow-x-auto rounded-md py-0.5"
        >
          {recent.map((ball) => (
            <div key={ball.seq} className="flex flex-col items-center gap-0.5">
              <OutcomePill outcome={ball.outcome} size="sm" />
              <span className="text-[10px] text-slate-400 tabular-nums">
                {ball.overNumber}.{ball.deliveryInOver}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
