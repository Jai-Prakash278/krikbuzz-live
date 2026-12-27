import {
  PlayerAnalysisContent,
  PlayerStatsSnapshot,
} from './player-analysis.types';

export const MAX_PLAYER_ANALYSIS_FIELD_LENGTH = 320;

export interface ValidatedPlayerAnalysisOutput {
  valid: boolean;
  reason?: string;
  analysis?: PlayerAnalysisContent;
}

const REQUIRED_KEYS = [
  'overview',
  'strengths',
  'impact',
  'areasForImprovement',
] as const;

const HTML_TAG_REGEX = /<[^>]*>/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_REGEX = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;
const MARKDOWN_INJECTION_REGEX = /(\[[^\]]*\]\([^)]*\)|```|\*\*|__)/;
const FORBIDDEN_UNTRACKED_REGEX =
  /\b(lbw|caught at|caught by|caught behind|clean bowled|stumped|run out|hit wicket|retired hurt|retired out|partnership|cover drive|pull shot|sweep shot|reverse sweep|hook shot|cut shot|straight drive|upper cut|flick|edged?|yorker|bouncer|full toss|slower ball|googly|doosra|leg break|off break|maiden|hat[- ]trick|bowling speed|km\/h|mph|weather|rain|pitch report|toss|drs|umpire|super over|man of the match|player of the match|stadium|crowd|attendance|injur(?:y|ed)|fitness|world record|career best|history|historically|previous match(?:es)?|form guide|will win|guaranteed|match[- ]winning|better than|worse than|compared to)\b/i;

const PROPER_PAIR_REGEX = /\b([A-Z][a-z]{2,}\s+[A-Z][a-z]{2,})\b/g;
const ALLOWED_CAPITALIZED_PHRASES = new Set<string>([
  'first innings',
  'second innings',
  'match scope',
  'strike rate',
  'economy rate',
  'dot ball',
  'dot balls',
  'no ball',
  'no balls',
  'run rate',
  'sample size',
  'limited sample',
  'insufficient data',
  'available sample',
  'batting runs',
  'team runs',
  'team total',
]);

function matchesAny(actual: number, expected: number, tolerance: number): boolean {
  return Math.abs(actual - expected) <= tolerance;
}

/**
 * Validates AI-generated player analysis strictly against the immutable snapshot.
 *
 * Enforces metric-specific associations (NOT merely "number exists somewhere in snapshot"):
 * - Batting `scored N` / `N batting runs` must equal `batting.runs`.
 * - Bowling `conceded N` / `for N runs` must equal `bowling.runsConceded`.
 * - `N runs` when batting-only must equal `batting.runs`; when bowling-only must equal `bowling.runsConceded`.
 * - `N wickets` must equal `bowling.wickets`.
 * - `N fours` / `N sixes` must equal `batting.fours` / `batting.sixes`.
 * - `SR N` / `strike rate N` must equal `batting.strikeRate`.
 * - `econ N` / `economy N` must equal `bowling.economy`.
 * - `N%` dot-ball percentage must equal `batting.dotBallPercentage` (or exact team run share).
 * - `X/Y` score pairs must match `teamContext.teamTotalRuns/teamContext.teamWickets`.
 * - Unknown capitalized two-word player names and untracked claims are rejected.
 *
 * Limitation: Heuristic validation reduces hallucination risk; it cannot mathematically
 * eliminate every subtle semantic error.
 */
export function validatePlayerAnalysisResponse(
  rawText: string,
  snapshot: PlayerStatsSnapshot,
): ValidatedPlayerAnalysisOutput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText.trim());
  } catch {
    return { valid: false, reason: 'MALFORMED_JSON' };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { valid: false, reason: 'INVALID_TOP_LEVEL_SHAPE' };
  }

  const obj = parsed as Record<string, unknown>;
  const keys = Object.keys(obj);
  for (const reqKey of REQUIRED_KEYS) {
    if (typeof obj[reqKey] !== 'string') {
      return { valid: false, reason: 'MISSING_REQUIRED_FIELDS' };
    }
  }
  if (keys.some((k) => !REQUIRED_KEYS.includes(k as (typeof REQUIRED_KEYS)[number]))) {
    return { valid: false, reason: 'UNEXPECTED_FIELDS' };
  }

  const cleaned: PlayerAnalysisContent = {
    overview: (obj.overview as string).trim().replace(/\s+/g, ' '),
    strengths: (obj.strengths as string).trim().replace(/\s+/g, ' '),
    impact: (obj.impact as string).trim().replace(/\s+/g, ' '),
    areasForImprovement: (obj.areasForImprovement as string).trim().replace(/\s+/g, ' '),
  };

  for (const key of REQUIRED_KEYS) {
    const text = cleaned[key];
    if (text.length === 0 || text.length > MAX_PLAYER_ANALYSIS_FIELD_LENGTH) {
      return { valid: false, reason: 'INVALID_FIELD_LENGTH' };
    }
  }

  const allowedNamePairs = new Set<string>(ALLOWED_CAPITALIZED_PHRASES);
  allowedNamePairs.add(snapshot.player.name.toLowerCase());
  allowedNamePairs.add(snapshot.player.teamName.toLowerCase());
  allowedNamePairs.add(snapshot.opponentTeam.name.toLowerCase());

  const allowedScorePairs = new Set<string>([
    `${snapshot.teamContext.teamTotalRuns}/${snapshot.teamContext.teamWickets}`,
  ]);

  const teamRunShare =
    snapshot.teamContext.teamTotalRuns > 0 && !snapshot.batting.didNotBat
      ? (snapshot.batting.runs * 100) / snapshot.teamContext.teamTotalRuns
      : null;

  const allowedDecimals = new Set<string>([
    snapshot.batting.strikeRate.toFixed(2),
    snapshot.batting.strikeRate.toFixed(1),
    snapshot.batting.dotBallPercentage.toFixed(2),
    snapshot.batting.dotBallPercentage.toFixed(1),
    snapshot.bowling.economy.toFixed(2),
    snapshot.bowling.economy.toFixed(1),
    snapshot.bowling.overs,
    snapshot.teamContext.teamOvers,
    snapshot.teamContext.teamRunRate.toFixed(2),
    snapshot.teamContext.teamRunRate.toFixed(1),
  ]);
  if (teamRunShare !== null) {
    allowedDecimals.add(teamRunShare.toFixed(1));
    allowedDecimals.add(teamRunShare.toFixed(2));
  }

  for (const key of REQUIRED_KEYS) {
    const text = cleaned[key];

    if (CONTROL_CHAR_REGEX.test(text)) {
      return { valid: false, reason: 'INVALID_CONTROL_CHAR' };
    }
    if (HTML_TAG_REGEX.test(text)) {
      return { valid: false, reason: 'HTML_FORBIDDEN' };
    }
    if (MARKDOWN_INJECTION_REGEX.test(text)) {
      return { valid: false, reason: 'MARKDOWN_FORBIDDEN' };
    }
    if (FORBIDDEN_UNTRACKED_REGEX.test(text)) {
      return { valid: false, reason: 'UNTRACKED_CLAIM' };
    }

    // Reject unknown two-word capitalized names (invented players / comparisons)
    for (const pairMatch of text.matchAll(PROPER_PAIR_REGEX)) {
      const candidate = pairMatch[1].toLowerCase();
      if (!allowedNamePairs.has(candidate)) {
        return { valid: false, reason: 'UNKNOWN_PLAYER_NAME' };
      }
    }

    // Validate X/Y score pairs
    for (const match of text.matchAll(/\b(\d+)\s*\/\s*(\d+)\b/g)) {
      const pair = `${Number(match[1])}/${Number(match[2])}`;
      if (!allowedScorePairs.has(pair)) {
        return { valid: false, reason: 'INVALID_SCORE_PAIR' };
      }
    }

    // Validate all decimal values exist in snapshot
    for (const match of text.matchAll(/\b(\d+\.\d+)\b/g)) {
      if (!allowedDecimals.has(match[1])) {
        return { valid: false, reason: 'UNKNOWN_DECIMAL_METRIC' };
      }
    }

    // Strict metric-specific associations (prevents cross-metric reuse of valid numbers)
    for (const m of text.matchAll(/\bscored\s+(\d+)\b/gi)) {
      if (snapshot.batting.didNotBat || Number(m[1]) !== snapshot.batting.runs) {
        return { valid: false, reason: 'BATTING_RUNS_MISMATCH' };
      }
    }
    for (const m of text.matchAll(/\bconced(?:ed|ing)\s+(\d+)\s*runs?\b/gi)) {
      if (snapshot.bowling.didNotBowl || Number(m[1]) !== snapshot.bowling.runsConceded) {
        return { valid: false, reason: 'RUNS_CONCEDED_MISMATCH' };
      }
    }
    for (const m of text.matchAll(/\bfor\s+(\d+)\s*runs?\b/gi)) {
      if (snapshot.bowling.didNotBowl || Number(m[1]) !== snapshot.bowling.runsConceded) {
        return { valid: false, reason: 'RUNS_CONCEDED_MISMATCH' };
      }
    }
    for (const m of text.matchAll(/\b(\d+)\s*wickets?\b/gi)) {
      if (Number(m[1]) !== snapshot.bowling.wickets) {
        return { valid: false, reason: 'BOWLING_WICKETS_MISMATCH' };
      }
    }
    for (const m of text.matchAll(/\b(\d+)\s*fours?\b/gi)) {
      if (Number(m[1]) !== snapshot.batting.fours) {
        return { valid: false, reason: 'FOURS_MISMATCH' };
      }
    }
    for (const m of text.matchAll(/\b(\d+)\s*six(?:es)?\b/gi)) {
      if (Number(m[1]) !== snapshot.batting.sixes) {
        return { valid: false, reason: 'SIXES_MISMATCH' };
      }
    }
    for (const m of text.matchAll(/\b(\d+)\s*wides?\b/gi)) {
      if (Number(m[1]) !== snapshot.bowling.wides) {
        return { valid: false, reason: 'WIDES_MISMATCH' };
      }
    }
    for (const m of text.matchAll(/\b(\d+)\s*no[- ]balls?\b/gi)) {
      if (Number(m[1]) !== snapshot.bowling.noBalls) {
        return { valid: false, reason: 'NO_BALLS_MISMATCH' };
      }
    }
    for (const m of text.matchAll(/\boff\s+(\d+)\s*balls?\b/gi)) {
      if (snapshot.batting.didNotBat || Number(m[1]) !== snapshot.batting.ballsFaced) {
        return { valid: false, reason: 'BALLS_FACED_MISMATCH' };
      }
    }
    for (const m of text.matchAll(/\b(?:sr|strike\s+rate)\s*(?:of\s+)?(\d+(?:\.\d+)?)\b/gi)) {
      if (
        snapshot.batting.didNotBat ||
        !matchesAny(Number(m[1]), snapshot.batting.strikeRate, 0.15)
      ) {
        return { valid: false, reason: 'STRIKE_RATE_MISMATCH' };
      }
    }
    for (const m of text.matchAll(/\b(?:econ(?:omy)?)\s*(?:rate\s+)?(?:of\s+)?(\d+(?:\.\d+)?)\b/gi)) {
      if (
        snapshot.bowling.didNotBowl ||
        !matchesAny(Number(m[1]), snapshot.bowling.economy, 0.05)
      ) {
        return { valid: false, reason: 'ECONOMY_MISMATCH' };
      }
    }
    for (const m of text.matchAll(/\b(\d+(?:\.\d+)?)\s*%/g)) {
      const pct = Number(m[1]);
      const matchesDot = matchesAny(pct, snapshot.batting.dotBallPercentage, 0.15);
      const matchesShare = teamRunShare !== null && matchesAny(pct, teamRunShare, 0.15);
      if (!matchesDot && !matchesShare) {
        return { valid: false, reason: 'PERCENTAGE_MISMATCH' };
      }
    }
    for (const m of text.matchAll(/\b(\d+)\s*batting\s+runs?\b/gi)) {
      if (snapshot.batting.didNotBat || Number(m[1]) !== snapshot.batting.runs) {
        return { valid: false, reason: 'BATTING_RUNS_MISMATCH' };
      }
    }
    // Single-discipline fallback guard: `N runs` must match that discipline's exact figure
    if (!snapshot.batting.didNotBat && snapshot.bowling.didNotBowl) {
      for (const m of text.matchAll(/\b(\d+)\s*runs?\b/gi)) {
        const val = Number(m[1]);
        if (val !== snapshot.batting.runs && val !== snapshot.teamContext.teamTotalRuns) {
          return { valid: false, reason: 'BATTING_RUNS_MISMATCH' };
        }
      }
    }
    if (snapshot.batting.didNotBat && !snapshot.bowling.didNotBowl) {
      for (const m of text.matchAll(/\b(\d+)\s*runs?\b/gi)) {
        const val = Number(m[1]);
        if (val !== snapshot.bowling.runsConceded && val !== snapshot.teamContext.teamTotalRuns) {
          return { valid: false, reason: 'RUNS_CONCEDED_MISMATCH' };
        }
      }
    }
  }

  return {
    valid: true,
    analysis: cleaned,
  };
}
