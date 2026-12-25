import { BALLS_PER_OVER, MAX_LEGAL_BALLS_PER_BOWLER_T20, SquadPlayerRef } from './cricket.types';

function roundToTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatOvers(legalBalls: number): string {
  if (!Number.isInteger(legalBalls) || legalBalls < 0) {
    throw new Error(`Invalid legalBalls value: ${legalBalls}`);
  }
  const completedOvers = Math.floor(legalBalls / BALLS_PER_OVER);
  const ballsInOver = legalBalls % BALLS_PER_OVER;
  return `${completedOvers}.${ballsInOver}`;
}

export function calculateCurrentRunRate(totalRuns: number, legalBalls: number): number {
  if (legalBalls <= 0 || totalRuns < 0) {
    return 0;
  }
  const rate = (totalRuns * BALLS_PER_OVER) / legalBalls;
  return Number.isFinite(rate) ? roundToTwoDecimals(rate) : 0;
}

export function calculateRequiredRunRate(
  targetRuns: number | null,
  totalRuns: number,
  legalBalls: number,
  maxLegalBalls: number,
): number | null {
  if (targetRuns === null) {
    return null;
  }
  const remainingRuns = targetRuns - totalRuns;
  if (remainingRuns <= 0) {
    return 0;
  }
  const remainingLegalBalls = maxLegalBalls - legalBalls;
  if (remainingLegalBalls <= 0) {
    return null;
  }
  const rate = (remainingRuns * BALLS_PER_OVER) / remainingLegalBalls;
  return Number.isFinite(rate) ? roundToTwoDecimals(rate) : null;
}

export function selectNextBowler(
  bowlingSquad: readonly SquadPlayerRef[],
  lastBowlerId: string | null,
  bowlerLegalBalls: Readonly<Record<string, number>>,
  maxBallsPerBowler: number = MAX_LEGAL_BALLS_PER_BOWLER_T20,
): string {
  if (bowlingSquad.length === 0) {
    throw new Error('Cannot select bowler from an empty squad');
  }

  // Prefer bowlers (higher battingOrder) with fewest legal balls, avoiding consecutive overs
  const ordered = [...bowlingSquad].sort((a, b) => b.battingOrder - a.battingOrder);

  const eligibleNotConsecutive = ordered.filter((p) => {
    const bowled = bowlerLegalBalls[p.id] ?? 0;
    return p.id !== lastBowlerId && bowled < maxBallsPerBowler;
  });

  if (eligibleNotConsecutive.length > 0) {
    eligibleNotConsecutive.sort(
      (a, b) =>
        (bowlerLegalBalls[a.id] ?? 0) - (bowlerLegalBalls[b.id] ?? 0) ||
        b.battingOrder - a.battingOrder,
    );
    return eligibleNotConsecutive[0].id;
  }

  // Fallback for shortened formats or unusual edge cases: any bowler under max quota
  const eligibleAny = ordered.filter((p) => (bowlerLegalBalls[p.id] ?? 0) < maxBallsPerBowler);
  if (eligibleAny.length > 0) {
    eligibleAny.sort(
      (a, b) =>
        (bowlerLegalBalls[a.id] ?? 0) - (bowlerLegalBalls[b.id] ?? 0) ||
        b.battingOrder - a.battingOrder,
    );
    return eligibleAny[0].id;
  }

  // Ultimate fallback: any player other than lastBowler
  const nonConsecutive = ordered.find((p) => p.id !== lastBowlerId);
  return (nonConsecutive ?? ordered[0]).id;
}
