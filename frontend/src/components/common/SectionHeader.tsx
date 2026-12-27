import type { ReactNode } from 'react';

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  action?: ReactNode;
  headingLevel?: 'h2' | 'h3';
  className?: string;
}

export function SectionHeader({
  title,
  subtitle,
  icon,
  action,
  headingLevel = 'h2',
  className = '',
}: SectionHeaderProps) {
  const Heading = headingLevel;
  return (
    <div className={`flex flex-wrap items-start justify-between gap-2 ${className}`}>
      <div className="min-w-0 space-y-0.5">
        <Heading className="flex items-center gap-2 text-base font-bold text-kb-text">
          {icon}
          <span className="truncate">{title}</span>
        </Heading>
        {subtitle ? <p className="text-xs text-kb-text-muted">{subtitle}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
