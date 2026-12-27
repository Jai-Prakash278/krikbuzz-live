import {
  PlayerAnalysisContent,
  PlayerStatsSnapshot,
} from './player-analysis.types';

/**
 * Generates strictly database-backed deterministic player performance analysis
 * without fabricating player abilities, techniques, or qualitative opinions.
 */
export function buildDeterministicPlayerAnalysis(
  snapshot: PlayerStatsSnapshot,
): PlayerAnalysisContent {
  const { player, batting, bowling, teamContext, insufficientData, limitedSample } = snapshot;

  if (insufficientData) {
    return {
      overview: `No recorded batting or bowling participation exists for ${player.name} (${player.teamShortName}) in this scope yet.`,
      strengths: 'Insufficient data to identify strengths because no deliveries are recorded.',
      impact: 'No measurable batting or bowling impact is recorded in this snapshot.',
      areasForImprovement:
        'Insufficient data to offer observations until the player bats or bowls.',
    };
  }

  const parts: string[] = [];
  if (!batting.didNotBat) {
    parts.push(
      `scored ${batting.runs} runs off ${batting.ballsFaced} balls (${batting.isOut ? 'out' : 'not out'}, SR ${batting.strikeRate.toFixed(2)})`,
    );
  }
  if (!bowling.didNotBowl) {
    parts.push(
      `took ${bowling.wickets} ${bowling.wickets === 1 ? 'wicket' : 'wickets'} for ${bowling.runsConceded} runs in ${bowling.overs} overs (economy ${bowling.economy.toFixed(2)})`,
    );
  }

  const overview = `${player.name} (${player.teamShortName}) ${parts.join(' and ')} as of sequence ${snapshot.asOfSeq}.${limitedSample ? ' Sample size is limited.' : ''}`;

  const strengthParts: string[] = [];
  if (!batting.didNotBat && (batting.fours > 0 || batting.sixes > 0)) {
    strengthParts.push(
      `Recorded ${batting.fours} fours and ${batting.sixes} sixes with the bat`,
    );
  }
  if (!bowling.didNotBowl && bowling.wickets > 0) {
    strengthParts.push(
      `Claimed ${bowling.wickets} ${bowling.wickets === 1 ? 'wicket' : 'wickets'} and ${bowling.dotBalls} dot balls`,
    );
  } else if (!bowling.didNotBowl && bowling.dotBalls > 0) {
    strengthParts.push(`Bowled ${bowling.dotBalls} dot balls`);
  }
  const strengths =
    strengthParts.length > 0
      ? `${strengthParts.join('; ')}.${limitedSample ? ' Evidence is based on a small sample.' : ''}`
      : 'No boundary or wicket highlights are recorded yet in the available sample.';

  const impactParts: string[] = [];
  if (!batting.didNotBat && teamContext.teamTotalRuns > 0) {
    const share = ((batting.runs * 100) / teamContext.teamTotalRuns).toFixed(1);
    impactParts.push(
      `Contributed ${batting.runs} of ${player.teamShortName}'s ${teamContext.teamTotalRuns}/${teamContext.teamWickets} (${share}% of team runs)`,
    );
  } else if (!batting.didNotBat) {
    impactParts.push(`Recorded ${batting.runs} batting runs in the team innings`);
  }
  if (!bowling.didNotBowl) {
    impactParts.push(
      `Bowled ${bowling.overs} overs conceding ${bowling.runsConceded} runs with ${bowling.wickets} ${bowling.wickets === 1 ? 'wicket' : 'wickets'}`,
    );
  }
  const impact = `${impactParts.join('; ')}.`;

  const improvementParts: string[] = [];
  if (limitedSample) {
    improvementParts.push('Available sample is small, so no firm improvement trend is established');
  } else {
    if (!batting.didNotBat && batting.dotBallPercentage >= 50) {
      improvementParts.push(
        `Dot-ball rate stands at ${batting.dotBallPercentage.toFixed(2)}% across ${batting.ballsFaced} balls faced`,
      );
    }
    if (!bowling.didNotBowl && (bowling.wides > 0 || bowling.noBalls > 0)) {
      improvementParts.push(
        `Recorded ${bowling.wides} wides and ${bowling.noBalls} no-balls`,
      );
    }
  }
  const areasForImprovement =
    improvementParts.length > 0
      ? `${improvementParts.join('; ')}.`
      : 'No clear negative indicator stands out from the recorded snapshot statistics.';

  return {
    overview,
    strengths,
    impact,
    areasForImprovement,
  };
}
