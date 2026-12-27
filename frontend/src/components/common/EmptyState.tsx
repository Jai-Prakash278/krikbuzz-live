import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      className={`kb-card-inset flex flex-col items-center justify-center gap-2 px-4 py-8 text-center ${className}`}
    >
      {icon ? <div className="text-kb-text-muted">{icon}</div> : null}
      <p className="text-sm font-semibold text-kb-text">{title}</p>
      {description ? (
        <p className="max-w-sm text-xs leading-relaxed text-kb-text-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  );
}
