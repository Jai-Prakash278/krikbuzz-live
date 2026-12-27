import { getTeamAccentClasses } from './teamAccent';

interface TeamBadgeProps {
  shortName: string;
  name?: string;
  size?: 'sm' | 'md' | 'lg';
  showName?: boolean;
  className?: string;
}

/**
 * Reusable fictional team monogram shield using subtle team accent colors.
 * Never replaces API team names with hardcoded strings.
 */
export function TeamBadge({
  shortName,
  name,
  size = 'md',
  showName = false,
  className = '',
}: TeamBadgeProps) {
  const accent = getTeamAccentClasses(shortName);
  const sizeClass =
    size === 'sm'
      ? 'h-7 w-7 text-[11px] rounded-md'
      : size === 'lg'
        ? 'h-11 w-11 text-sm rounded-xl'
        : 'h-9 w-9 text-xs rounded-lg';

  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <span
        aria-label={name ? `${name} (${shortName})` : shortName}
        className={`inline-flex shrink-0 items-center justify-center font-extrabold tracking-wide ring-1 ${sizeClass} ${accent.badge}`}
      >
        {shortName}
      </span>
      {showName && name ? (
        <span className="truncate font-bold text-kb-text">{name}</span>
      ) : null}
    </span>
  );
}
