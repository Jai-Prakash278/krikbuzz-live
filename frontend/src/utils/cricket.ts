import type { BallRecord } from '../types/match';
import type { DeliveryOutcome } from '../types/realtime';

export const BALLS_PER_OVER = 6;

export function formatOversFromLegalBalls(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  return `${Math.floor(safeBalls / BALLS_PER_OVER)}.${safeBalls % BALLS_PER_OVER}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * BALLS_PER_OVER) / legalBalls).toFixed(2));
}

export function calculateStrikeRate(runs: number, ballsFaced: number): number {
  if (ballsFaced <= 0) return 0;
  return Number(((runs * 100) / ballsFaced).toFixed(1));
}

export function calculateEconomyRate(runsConceded: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runsConceded * BALLS_PER_OVER) / legalBalls).toFixed(2));
}

export function formatOutcomeShort(outcome: DeliveryOutcome): string {
  switch (outcome) {
    case 'DOT':
      return '•';
    case 'SINGLE':
      return '1';
    case 'DOUBLE':
      return '2';
    case 'TRIPLE':
      return '3';
    case 'FOUR':
      return '4';
    case 'SIX':
      return '6';
    case 'WICKET':
      return 'W';
    case 'WIDE':
      return 'Wd';
    case 'NO_BALL':
      return 'Nb';
  }
}

export function formatOutcomeLabel(outcome: DeliveryOutcome): string {
  switch (outcome) {
    case 'DOT':
      return 'Dot ball, no run';
    case 'SINGLE':
      return '1 run';
    case 'DOUBLE':
      return '2 runs';
    case 'TRIPLE':
      return '3 runs';
    case 'FOUR':
      return 'Four runs boundary';
    case 'SIX':
      return 'Six runs maximum';
    case 'WICKET':
      return 'Wicket fallen';
    case 'WIDE':
      return 'Wide extra, illegal delivery';
    case 'NO_BALL':
      return 'No-ball extra, illegal delivery';
  }
}

export function formatDisplayOverDelivery(overNumber: number, deliveryInOver: number): string {
  return `${overNumber}.${deliveryInOver}`;
}

export interface BattingScorecardRow {
  key: string;
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
}

export interface BowlingScorecardRow {
  key: string;
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface InningsScorecard {
  inningsNumber: number;
  totalRuns: number;
  wickets: number;
  extras: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  batters: BattingScorecardRow[];
  bowlers: BowlingScorecardRow[];
}

/**
 * Pure scorecard derivation strictly from complete persisted innings balls for one cycle.
 * Never derives an innings scorecard from a truncated slice.
 */
export function buildInningsScorecard(
  cycleBalls: readonly BallRecord[],
  inningsNumber: number,
): InningsScorecard | null {
  const inningsBalls = cycleBalls
    .filter((b) => b.inningsNumber === inningsNumber)
    .sort((a, b) => a.seq - b.seq);

  if (inningsBalls.length === 0) {
    return null;
  }

  const battersMap = new Map<string, BattingScorecardRow>();
  const bowlersMap = new Map<string, BowlingScorecardRow>();
  let extras = 0;

  for (const ball of inningsBalls) {
    extras += ball.extraRuns;

    const batterKey = ball.batterId ?? ball.batterName;
    let batter = battersMap.get(batterKey);
    if (!batter) {
      batter = {
        key: batterKey,
        name: ball.batterName || 'Unknown batter',
        runs: 0,
        ballsFaced: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
      };
      battersMap.set(batterKey, batter);
    }
    batter.runs += ball.batterRuns;
    // Matches simulator rule: wides do not count as balls faced; legal balls and no-balls do
    if (ball.isLegal || ball.outcome === 'NO_BALL') {
      batter.ballsFaced += 1;
    }
    if (ball.outcome === 'FOUR') batter.fours += 1;
    if (ball.outcome === 'SIX') batter.sixes += 1;
    if (ball.isWicket) batter.isOut = true;

    const bowlerKey = ball.bowlerId ?? ball.bowlerName;
    let bowler = bowlersMap.get(bowlerKey);
    if (!bowler) {
      bowler = {
        key: bowlerKey,
        name: ball.bowlerName || 'Unknown bowler',
        legalBalls: 0,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        economy: 0,
      };
      bowlersMap.set(bowlerKey, bowler);
    }
    bowler.runsConceded += ball.totalRuns;
    if (ball.isLegal) bowler.legalBalls += 1;
    if (ball.isWicket) bowler.wickets += 1;
  }

  const lastBall = inningsBalls[inningsBalls.length - 1];
  const batters = Array.from(battersMap.values()).map((row) => ({
    ...row,
    strikeRate: calculateStrikeRate(row.runs, row.ballsFaced),
  }));
  const bowlers = Array.from(bowlersMap.values()).map((row) => ({
    ...row,
    overs: formatOversFromLegalBalls(row.legalBalls),
    economy: calculateEconomyRate(row.runsConceded, row.legalBalls),
  }));

  return {
    inningsNumber,
    totalRuns: lastBall.scoreAfter,
    wickets: lastBall.wicketsAfter,
    extras,
    legalBalls: lastBall.legalBallsAfter,
    overs: formatOversFromLegalBalls(lastBall.legalBallsAfter),
    runRate: calculateRunRate(lastBall.scoreAfter, lastBall.legalBallsAfter),
    batters,
    bowlers,
  };
}

export function formatRelativeTime(isoTimestamp: string): string {
  const ts = Date.parse(isoTimestamp);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
