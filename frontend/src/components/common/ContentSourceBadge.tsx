import { Database, FileText, Sparkles } from 'lucide-react';

export type ContentSourceKind =
  | 'AI_GENERATED'
  | 'AI_GROUNDED'
  | 'DATA_SUMMARY'
  | 'DATA_ANALYSIS'
  | 'DATA_ANSWER'
  | 'TEMPLATE';

interface ContentSourceBadgeProps {
  kind: ContentSourceKind;
  className?: string;
}

const SOURCE_CONFIG: Record<
  ContentSourceKind,
  { label: string; isAi: boolean; icon: 'sparkles' | 'database' | 'template' }
> = {
  AI_GENERATED: { label: 'AI GENERATED', isAi: true, icon: 'sparkles' },
  AI_GROUNDED: { label: 'AI GROUNDED', isAi: true, icon: 'sparkles' },
  DATA_SUMMARY: { label: 'DATA SUMMARY', isAi: false, icon: 'database' },
  DATA_ANALYSIS: { label: 'DATA ANALYSIS', isAi: false, icon: 'database' },
  DATA_ANSWER: { label: 'DATA ANSWER', isAi: false, icon: 'database' },
  TEMPLATE: { label: 'TEMPLATE', isAi: false, icon: 'template' },
};

/**
 * Consistent source-provenance pill distinguishing Gemini-generated content
 * (violet sparkle) from deterministic database or template records (neutral slate).
 */
export function ContentSourceBadge({ kind, className = '' }: ContentSourceBadgeProps) {
  const cfg = SOURCE_CONFIG[kind];
  const colorClass = cfg.isAi
    ? 'bg-violet-500/15 text-[#ddd6fe] ring-1 ring-violet-400/45'
    : 'bg-slate-700/70 text-slate-200 ring-1 ring-slate-600/80';

  return (
    <span
      data-source-kind={kind}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider leading-tight ${colorClass} ${className}`}
    >
      {cfg.icon === 'sparkles' ? (
        <Sparkles className="h-3 w-3 text-[#a78bfa]" aria-hidden="true" />
      ) : cfg.icon === 'database' ? (
        <Database className="h-3 w-3 text-slate-300" aria-hidden="true" />
      ) : (
        <FileText className="h-3 w-3 text-slate-300" aria-hidden="true" />
      )}
      <span>{cfg.label}</span>
    </span>
  );
}
