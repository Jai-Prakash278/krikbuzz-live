interface BrandLogoProps {
  variant?: 'full' | 'compact' | 'icon';
  className?: string;
}

/**
 * Original Krikbuzz Live SVG mark: rounded obsidian badge housing a cricket ball
 * and dual seam arcs in emerald green (no third-party or board assets).
 */
export function BrandLogo({ variant = 'full', className = '' }: BrandLogoProps) {
  const iconSize = variant === 'compact' ? 28 : 32;
  const wordmarkClass =
    variant === 'compact'
      ? 'kb-display truncate text-lg font-extrabold leading-none text-kb-text'
      : 'kb-display truncate text-xl font-extrabold leading-none text-kb-text';

  return (
    <span className={`inline-flex shrink-0 items-center gap-2.5 ${className}`}>
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="1"
          y="1"
          width="30"
          height="30"
          rx="8"
          fill="#0B1B15"
          stroke="#22C55E"
          strokeOpacity="0.55"
          strokeWidth="1.75"
        />
        <circle cx="16" cy="16" r="8.25" stroke="#22C55E" strokeWidth="2" />
        <path
          d="M11 10.6c2.5 2.8 2.5 8 0 10.8M21 10.6c-2.5 2.8-2.5 8 0 10.8"
          stroke="#22C55E"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
      {variant !== 'icon' ? (
        <span className={wordmarkClass}>
          Krikbuzz <span className="text-kb-accent">Live</span>
        </span>
      ) : null}
    </span>
  );
}
