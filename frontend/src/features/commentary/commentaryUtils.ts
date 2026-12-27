import type { BallRecord } from '../../types/match';
import { BALLS_PER_OVER } from '../../utils/cricket';

export type CommentaryFilter = 'all' | 'boundaries' | 'wickets';

export interface OverSummaryBanner {
  key: string;
  inningsNumber: number;
  overNumber: number;
  displayOver: number;
  isCompleteOver: boolean;
  runsInOver: number;
  wicketsInOver: number;
  extrasInOver: number;
  legalDeliveries: number;
  legalBallsAfter: number;
  totalDeliveries: number;
  scoreAfter: number;
  wicketsAfter: number;
  /** True if the next innings starts right after this delivery mid-over. */
  isInningsEndMidOver: boolean;
}

export type CommentaryFeedEntry =
  | { kind: 'over_summary'; summary: OverSummaryBanner }
  | { kind: 'ball'; ball: BallRecord };

/**
 * Filters a local delivery array strictly by actual outcome / wicket flags.
 * Never mutates match state, cursor, or triggers network calls.
 */
export function filterCommentaryBalls(
  balls: readonly BallRecord[],
  filter: CommentaryFilter,
): BallRecord[] {
  if (filter === 'all') return [...balls];
  if (filter === 'boundaries') {
    return balls.filter((b) => b.outcome === 'FOUR' || b.outcome === 'SIX');
  }
  return balls.filter((b) => b.isWicket);
}

/**
 * Builds newest-first commentary entries with truthful end-of-over banners.
 *
 * Rules:
 * - An over is marked complete ONLY when it has exactly 6 legal deliveries
 *   (illegal deliveries such as wides/no-balls do NOT count toward the 6).
 * - If the history appears partial for an over (e.g., fewer than 6 legal balls
 *   and not followed by an innings transition), no fabricated totals are shown
 *   as a completed over — only a plain over separator or innings-end divider.
 */
export function buildCommentaryEntries(
  allCycleBallsAsc: readonly BallRecord[],
  filter: CommentaryFilter,
  visibleCount: number,
): {
  entries: CommentaryFeedEntry[];
  totalMatching: number;
  remaining: number;
} {
  if (filter !== 'all') {
    const matchingAsc = filterCommentaryBalls(allCycleBallsAsc, filter);
    const orderedNewest = [...matchingAsc].reverse();
    const slice = orderedNewest.slice(0, visibleCount);
    return {
      entries: slice.map((ball) => ({ kind: 'ball', ball })),
      totalMatching: orderedNewest.length,
      remaining: Math.max(0, orderedNewest.length - slice.length),
    };
  }

  // Group all loaded balls by (cycleNumber, inningsNumber, overNumber)
  const overGroups = new Map<string, BallRecord[]>();
  for (const ball of allCycleBallsAsc) {
    const key = `${ball.cycleNumber}-${ball.inningsNumber}-${ball.overNumber}`;
    const group = overGroups.get(key);
    if (group) {
      group.push(ball);
    } else {
      overGroups.set(key, [ball]);
    }
  }

  const orderedNewest = [...allCycleBallsAsc].reverse();
  const visibleBalls = orderedNewest.slice(0, visibleCount);
  const entries: CommentaryFeedEntry[] = [];

  for (let i = 0; i < visibleBalls.length; i += 1) {
    const ball = visibleBalls[i];
    const ascIdx = allCycleBallsAsc.length - 1 - i;
    const nextBallAsc = ascIdx + 1 < allCycleBallsAsc.length ? allCycleBallsAsc[ascIdx + 1] : null;
    const groupKey = `${ball.cycleNumber}-${ball.inningsNumber}-${ball.overNumber}`;
    const group = overGroups.get(groupKey) ?? [];
    const lastInGroup = group[group.length - 1];

    // Insert banner immediately ABOVE (before in newest-first order) the final ball of an over
    if (lastInGroup && lastInGroup.seq === ball.seq) {
      const legalDeliveries = group.reduce((acc, b) => acc + (b.isLegal ? 1 : 0), 0);
      const firstBallInGroup = group[0];
      const legalBeforeFirst = firstBallInGroup
        ? firstBallInGroup.legalBallsAfter - (firstBallInGroup.isLegal ? 1 : 0)
        : 0;
      const hasFullOverStart =
        Boolean(firstBallInGroup) && legalBeforeFirst === ball.overNumber * BALLS_PER_OVER;
      const isCompleteOver = hasFullOverStart && legalDeliveries === BALLS_PER_OVER;
      const isInningsEndMidOver =
        !isCompleteOver &&
        nextBallAsc !== null &&
        nextBallAsc.inningsNumber > ball.inningsNumber;

      if (isCompleteOver || isInningsEndMidOver) {
        const runsInOver = group.reduce((acc, b) => acc + b.totalRuns, 0);
        const wicketsInOver = group.reduce((acc, b) => acc + (b.isWicket ? 1 : 0), 0);
        const extrasInOver = group.reduce((acc, b) => acc + b.extraRuns, 0);

        entries.push({
          kind: 'over_summary',
          summary: {
            key: `ov-${groupKey}-${ball.seq}`,
            inningsNumber: ball.inningsNumber,
            overNumber: ball.overNumber,
            displayOver: ball.overNumber + 1,
            isCompleteOver,
            runsInOver: hasFullOverStart ? runsInOver : -1,
            wicketsInOver: hasFullOverStart ? wicketsInOver : -1,
            extrasInOver: hasFullOverStart ? extrasInOver : -1,
            legalDeliveries,
            legalBallsAfter: ball.legalBallsAfter,
            totalDeliveries: group.length,
            scoreAfter: ball.scoreAfter,
            wicketsAfter: ball.wicketsAfter,
            isInningsEndMidOver,
          },
        });
      }
    }

    entries.push({ kind: 'ball', ball });
  }

  return {
    entries,
    totalMatching: orderedNewest.length,
    remaining: Math.max(0, orderedNewest.length - visibleBalls.length),
  };
}
