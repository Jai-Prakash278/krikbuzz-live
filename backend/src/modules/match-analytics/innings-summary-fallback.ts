import { InningsStatsSnapshot } from './entities/innings-summary.entity';

export interface DeterministicInningsSummary {
  summary: string;
  highlights: [string, string, string];
}

/**
 * Generates a strictly grounded deterministic innings summary and exactly three
 * data-backed highlights without inventing untracked cricket details.
 */
export function buildDeterministicInningsSummary(
  snapshot: InningsStatsSnapshot,
): DeterministicInningsSummary {
  const { battingTeamName, bowlingTeamName, totalRuns, wickets, overs, runRate } = snapshot;

  const reasonPhrase =
    snapshot.completionReason === 'TARGET_REACHED'
      ? `to chase down ${snapshot.targetRuns ?? totalRuns}`
      : snapshot.completionReason === 'ALL_OUT'
        ? 'before being bowled out'
        : 'in their innings';

  const resultSuffix = snapshot.chaseResultSummary
    ? ` ${snapshot.chaseResultSummary}.`
    : snapshot.inningsNumber === 1
      ? ` Target set for ${bowlingTeamName}: ${totalRuns + 1}.`
      : '';

  const summary =
    `${battingTeamName} finished on ${totalRuns}/${wickets} in ${overs} overs ` +
    `(run rate ${runRate.toFixed(2)}) ${reasonPhrase} against ${bowlingTeamName}.${resultSuffix}`;

  const highlights: string[] = [];

  // 1. Top batting highlight (or scoring summary for low-information innings)
  const topBatter = snapshot.topBatters[0];
  if (topBatter) {
    highlights.push(
      `${topBatter.name} led the batting with ${topBatter.runs} runs off ${topBatter.ballsFaced} ` +
        `balls (SR ${topBatter.strikeRate.toFixed(1)}, ${topBatter.fours} fours, ${topBatter.sixes} sixes).`,
    );
  } else {
    highlights.push(
      `${battingTeamName} posted ${totalRuns}/${wickets} across ${overs} overs at ${runRate.toFixed(2)} runs per over.`,
    );
  }

  // 2. Top bowling highlight (or wicket/extras summary)
  const topBowler = snapshot.topBowlers[0];
  if (topBowler) {
    highlights.push(
      `${topBowler.name} topped the bowling for ${bowlingTeamName} with ${topBowler.wickets} ` +
        `${topBowler.wickets === 1 ? 'wicket' : 'wickets'} for ${topBowler.runsConceded} runs in ${topBowler.overs} overs (econ ${topBowler.economy.toFixed(2)}).`,
    );
  } else {
    highlights.push(
      `Extras accounted for ${snapshot.totalExtras} runs (${snapshot.wides} wides, ${snapshot.noBalls} no-balls).`,
    );
  }

  // 3. Peak over, phase breakdown, or extras/target highlight
  const bestOver = snapshot.highestScoringOvers[0];
  if (bestOver) {
    highlights.push(
      `Over ${bestOver.displayOver} was the highest-scoring over with ${bestOver.runs} runs ` +
        `(${bestOver.wickets} ${bestOver.wickets === 1 ? 'wicket' : 'wickets'}); extras totalled ${snapshot.totalExtras} (${snapshot.wides} wides, ${snapshot.noBalls} no-balls).`,
    );
  } else if (snapshot.phases.length > 0) {
    const p = snapshot.phases[0];
    highlights.push(
      `${battingTeamName} scored ${p.runs}/${p.wickets} in ${p.overs} overs during the ${p.label} phase (${p.runRate.toFixed(2)} RR).`,
    );
  } else {
    highlights.push(
      `${battingTeamName} completed the innings at ${totalRuns}/${wickets} after ${overs} overs.`,
    );
  }

  return {
    summary,
    highlights: [highlights[0], highlights[1], highlights[2]],
  };
}
