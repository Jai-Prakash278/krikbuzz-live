export interface TeamAccentClasses {
  badge: string;
  label: string;
  border: string;
}

export function getTeamAccentClasses(shortName: string): TeamAccentClasses {
  const code = shortName.trim().toUpperCase();
  if (code === 'IND') {
    return {
      badge: 'bg-sky-500/15 text-[#38bdf8] ring-sky-400/45',
      label: 'text-[#38bdf8]',
      border: 'border-sky-400/50',
    };
  }
  if (code === 'AUS') {
    return {
      badge: 'bg-amber-400/15 text-[#facc15] ring-amber-400/50',
      label: 'text-[#facc15]',
      border: 'border-amber-400/55',
    };
  }
  return {
    badge: 'bg-slate-700/60 text-slate-200 ring-slate-500/45',
    label: 'text-slate-300',
    border: 'border-kb-border',
  };
}
