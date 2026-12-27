import type { DeliveryOutcome } from '../../types/realtime';
import { formatOutcomeLabel, formatOutcomeShort } from '../../utils/cricket';

interface OutcomePillProps {
  outcome: DeliveryOutcome;
  size?: 'sm' | 'md';
}

/**
 * Shared semantic cricket delivery marker using approved UI3.1 palette:
 * - FOUR: emerald green (#22C55E)
 * - SIX: sky blue (#38BDF8)
 * - WICKET: red (#EF4444)
 * - WIDE / NO_BALL: amber (#F59E0B)
 * - DOT ('0'): muted neutral
 * - SINGLE / DOUBLE / TRIPLE: neutral slate
 */
export function OutcomePill({ outcome, size = 'md' }: OutcomePillProps) {
  let colorClass = 'bg-slate-700/75 text-slate-100 border-slate-500/60';
  if (outcome === 'DOT') {
    colorClass = 'bg-kb-inset text-kb-text-muted border-kb-border';
  } else if (outcome === 'FOUR') {
    colorClass = 'bg-emerald-500/15 text-[#22c55e] border-emerald-500/50';
  } else if (outcome === 'SIX') {
    colorClass = 'bg-sky-500/15 text-[#38bdf8] border-sky-400/55';
  } else if (outcome === 'WICKET') {
    colorClass = 'bg-red-500/15 text-[#f87171] border-red-500/55';
  } else if (outcome === 'WIDE' || outcome === 'NO_BALL') {
    colorClass = 'bg-amber-500/15 text-[#fbbf24] border-amber-500/50';
  }

  const sizeClass =
    size === 'sm' ? 'h-7 min-w-7 px-1.5 text-xs' : 'h-8 min-w-8 px-2 text-xs';

  return (
    <span
      data-outcome={outcome}
      aria-label={formatOutcomeLabel(outcome)}
      title={formatOutcomeLabel(outcome)}
      className={`kb-tabular inline-flex shrink-0 items-center justify-center rounded-full border font-bold ${sizeClass} ${colorClass}`}
    >
      {formatOutcomeShort(outcome)}
    </span>
  );
}
