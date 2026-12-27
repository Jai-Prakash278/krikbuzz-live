import type { HTMLAttributes, ReactNode } from 'react';
import { getTeamAccentClasses } from './teamAccent';

export type SurfaceCardVariant = 'default' | 'elevated' | 'inset' | 'ai' | 'team';

interface SurfaceCardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: SurfaceCardVariant;
  teamShortName?: string;
  children: ReactNode;
}

/**
 * Presentational container primitive enforcing unified dark broadcast surfaces,
 * subtle borders, and consistent spacing tokens.
 */
export function SurfaceCard({
  variant = 'default',
  teamShortName,
  className = '',
  children,
  ...rest
}: SurfaceCardProps) {
  let baseClass = 'kb-card';
  if (variant === 'elevated') {
    baseClass = 'kb-card-elevated';
  } else if (variant === 'inset') {
    baseClass = 'kb-card-inset';
  } else if (variant === 'ai') {
    baseClass = 'kb-card-ai';
  } else if (variant === 'team') {
    const accent = getTeamAccentClasses(teamShortName ?? '');
    baseClass = `rounded-xl border bg-kb-inset ${accent.border}`;
  }

  return (
    <div className={`${baseClass} ${className}`} {...rest}>
      {children}
    </div>
  );
}
