import { useMemo, useState } from 'react';
import type { BallRecord, MatchSummary } from '../../types/match';
import { buildInningsScorecard } from '../../utils/cricket';

interface ScorecardPanelProps {
  match: MatchSummary;
  cycleBalls: readonly BallRecord[];
}

export function ScorecardPanel({ match, cycleBalls }: ScorecardPanelProps) {
  const inn1 = useMemo(() => buildInningsScorecard(cycleBalls, 1), [cycleBalls]);
  const inn2 = useMemo(() => buildInningsScorecard(cycleBalls, 2), [cycleBalls]);

  const [selectedInnings, setSelectedInnings] = useState<1 | 2>(
    match.currentInningsNumber === 2 ? 2 : 1,
  );

  const active = selectedInnings === 2 ? inn2 ?? inn1 : inn1 ?? inn2;
  const activeInningsNumber = active?.inningsNumber ?? selectedInnings;
  const activeTeamName =
    activeInningsNumber === 1 ? match.teamA.name : match.teamB.name;

  return (
    <section aria-label="Scorecard" className="kb-card space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[var(--kb-text)]">Scorecard</h2>
          <p className="text-xs text-[var(--kb-text-muted)]">
            Computed from complete persisted deliveries for cycle {match.currentCycle}.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-[var(--kb-border)] bg-[var(--kb-bg)] p-0.5">
          <button
            type="button"
            onClick={() => setSelectedInnings(1)}
            aria-pressed={activeInningsNumber === 1}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeInningsNumber === 1
                ? 'bg-[var(--kb-elevated)] text-[var(--kb-text)]'
                : 'text-[var(--kb-text-muted)] hover:text-[var(--kb-text)]'
            }`}
          >
            {match.teamA.shortName} (1st)
          </button>
          <button
            type="button"
            onClick={() => setSelectedInnings(2)}
            disabled={!inn2}
            aria-pressed={activeInningsNumber === 2}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              activeInningsNumber === 2
                ? 'bg-[var(--kb-elevated)] text-[var(--kb-text)]'
                : 'text-[var(--kb-text-muted)] hover:text-[var(--kb-text)]'
            }`}
          >
            {match.teamB.shortName} (2nd)
          </button>
        </div>
      </div>

      {!active ? (
        <div className="kb-card-elevated py-8 text-center text-sm text-[var(--kb-text-muted)]">
          No deliveries have been bowled in this cycle yet.
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--kb-elevated)] px-3.5 py-2.5">
            <span className="text-sm font-bold text-[var(--kb-text)]">
              {activeTeamName} — Innings {active.inningsNumber}
            </span>
            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
              <span className="font-bold text-emerald-300">
                {active.totalRuns}/{active.wickets} ({active.overs} ov)
              </span>
              <span className="text-[var(--kb-text-muted)]">Extras: {active.extras}</span>
              <span className="text-[var(--kb-text-muted)]">RR: {active.runRate.toFixed(2)}</span>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--kb-text-muted)]">
              Batting
            </h3>
            <div className="overflow-x-auto rounded-lg border border-[var(--kb-border)]">
              <table className="w-full min-w-[420px] border-collapse text-left text-xs sm:text-sm">
                <thead className="bg-[var(--kb-elevated)] text-[11px] uppercase tracking-wider text-[var(--kb-text-muted)]">
                  <tr>
                    <th scope="col" className="px-3 py-2">Batter</th>
                    <th scope="col" className="px-2 py-2 text-right">R</th>
                    <th scope="col" className="px-2 py-2 text-right">B</th>
                    <th scope="col" className="px-2 py-2 text-right">4s</th>
                    <th scope="col" className="px-2 py-2 text-right">6s</th>
                    <th scope="col" className="px-3 py-2 text-right">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--kb-border)] tabular-nums">
                  {active.batters.map((row) => (
                    <tr key={row.key} className="hover:bg-[var(--kb-elevated)]/40">
                      <td className="px-3 py-2 font-medium text-slate-100">
                        {row.name}
                        <span className="ml-2 text-[10px] font-semibold uppercase text-slate-400">
                          {row.isOut ? 'out' : 'not out'}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-right font-bold text-[var(--kb-text)]">
                        {row.runs}
                      </td>
                      <td className="px-2 py-2 text-right text-[var(--kb-text-muted)]">
                        {row.ballsFaced}
                      </td>
                      <td className="px-2 py-2 text-right text-emerald-300">{row.fours}</td>
                      <td className="px-2 py-2 text-right text-violet-300">{row.sixes}</td>
                      <td className="px-3 py-2 text-right text-[var(--kb-text-muted)]">
                        {row.strikeRate.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--kb-text-muted)]">
              Bowling
            </h3>
            <div className="overflow-x-auto rounded-lg border border-[var(--kb-border)]">
              <table className="w-full min-w-[420px] border-collapse text-left text-xs sm:text-sm">
                <thead className="bg-[var(--kb-elevated)] text-[11px] uppercase tracking-wider text-[var(--kb-text-muted)]">
                  <tr>
                    <th scope="col" className="px-3 py-2">Bowler</th>
                    <th scope="col" className="px-2 py-2 text-right">O</th>
                    <th scope="col" className="px-2 py-2 text-right">R</th>
                    <th scope="col" className="px-2 py-2 text-right">W</th>
                    <th scope="col" className="px-3 py-2 text-right">Econ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--kb-border)] tabular-nums">
                  {active.bowlers.map((row) => (
                    <tr key={row.key} className="hover:bg-[var(--kb-elevated)]/40">
                      <td className="px-3 py-2 font-medium text-slate-100">{row.name}</td>
                      <td className="px-2 py-2 text-right text-[var(--kb-text-muted)]">
                        {row.overs}
                      </td>
                      <td className="px-2 py-2 text-right text-[var(--kb-text-muted)]">
                        {row.runsConceded}
                      </td>
                      <td className="px-2 py-2 text-right font-bold text-red-300">
                        {row.wickets}
                      </td>
                      <td className="px-3 py-2 text-right text-[var(--kb-text-muted)]">
                        {row.economy.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
