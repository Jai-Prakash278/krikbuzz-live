import { Medal } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import type { LeaderboardEntry } from '../../types/predictions';

interface LeaderboardPanelProps {
  entries: readonly LeaderboardEntry[];
  cycleNumber: number;
  isLoading?: boolean;
}

export function LeaderboardPanel({
  entries,
  cycleNumber,
  isLoading = false,
}: LeaderboardPanelProps) {
  const { user } = useAuth();
  const currentUserEntry = user ? entries.find((e) => e.userId === user.id) : undefined;

  return (
    <section aria-label="Prediction leaderboard" className="kb-card space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-bold text-[var(--kb-text)]">
          <Medal className="h-4 w-4 text-amber-300" aria-hidden="true" />
          Leaderboard
        </h2>
        <span className="text-[11px] font-medium text-[var(--kb-text-muted)]">
          Cycle {cycleNumber}
        </span>
      </div>

      {currentUserEntry ? (
        <div className="flex items-center justify-between rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs">
          <span className="font-semibold text-emerald-200">
            Your rank: #{currentUserEntry.rank}
          </span>
          <span className="font-bold text-emerald-300 tabular-nums">
            {currentUserEntry.points} pts
          </span>
        </div>
      ) : null}

      {isLoading ? (
        <p className="py-4 text-center text-xs text-[var(--kb-text-muted)]" role="status">
          Loading leaderboard...
        </p>
      ) : entries.length === 0 ? (
        <div className="kb-card-elevated py-6 text-center text-xs text-[var(--kb-text-muted)]">
          No predictions have been settled yet.
        </div>
      ) : (
        <ol className="space-y-1.5">
          {entries.slice(0, 10).map((entry) => {
            const isMe = user?.id === entry.userId;
            const isFirst = entry.rank === 1;
            const rankTone =
              entry.rank === 1
                ? 'bg-amber-500/20 text-kb-australia ring-amber-400/45'
                : entry.rank === 2
                  ? 'bg-slate-400/20 text-kb-text-secondary ring-slate-400/40'
                  : entry.rank === 3
                    ? 'bg-orange-500/20 text-orange-300 ring-orange-500/40'
                    : 'bg-kb-bg text-kb-text-muted ring-kb-border';

            return (
              <li
                key={entry.userId}
                className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                  isMe
                    ? 'border-emerald-500/50 bg-emerald-500/10'
                    : isFirst
                      ? 'border-amber-400/40 bg-kb-inset'
                      : 'border-kb-border bg-kb-elevated/60'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums ring-1 ${rankTone}`}
                  >
                    {entry.rank}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-100">
                      {entry.name}
                      {isMe ? (
                        <span className="ml-1.5 text-[10px] font-bold text-emerald-300">
                          (You)
                        </span>
                      ) : null}
                    </p>
                    <p className="text-[11px] text-[var(--kb-text-muted)] tabular-nums">
                      {entry.correctPredictions} exact • {entry.totalPredictions} picks
                    </p>
                  </div>
                </div>
                <span className="shrink-0 text-sm font-extrabold text-[var(--kb-text)] tabular-nums">
                  {entry.points}
                  <span className="ml-0.5 text-[10px] font-medium text-[var(--kb-text-muted)]">
                    pts
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
