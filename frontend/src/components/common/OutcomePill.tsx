import type { DeliveryOutcome } from '../../types/realtime';
import { formatOutcomeLabel, formatOutcomeShort } from '../../utils/cricket';

interface OutcomePillProps {
  outcome: DeliveryOutcome;
  size?: 'sm' | 'md';
}

export function OutcomePill({ outcome, size = 'md' }: OutcomePillProps) {
  let colorClass = 'bg-slate-700/80 text-slate-100 border-slate-600/80';
  if (outcome === 'FOUR') {
    colorClass = 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50';
  } else if (outcome === 'SIX') {
    colorClass = 'bg-violet-500/20 text-violet-300 border-violet-500/50';
  } else if (outcome === 'WICKET') {
    colorClass = 'bg-red-500/20 text-red-300 border-red-500/50';
  } else if (outcome === 'WIDE' || outcome === 'NO_BALL') {
    colorClass = 'bg-amber-500/20 text-amber-200 border-amber-500/50';
  }

  const sizeClass =
    size === 'sm' ? 'h-7 min-w-7 px-1.5 text-xs' : 'h-8 min-w-8 px-2 text-xs';

  return (
    <span
      aria-label={formatOutcomeLabel(outcome)}
      title={formatOutcomeLabel(outcome)}
      className={`inline-flex shrink-0 items-center justify-center rounded-full border font-bold tabular-nums ${sizeClass} ${colorClass}`}
    >
      {formatOutcomeShort(outcome)}
    </span>
  );
}
