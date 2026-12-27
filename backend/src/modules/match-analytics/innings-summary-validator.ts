import { InningsStatsSnapshot } from './entities/innings-summary.entity';

export const MAX_INNINGS_SUMMARY_LENGTH = 400;
export const MAX_INNINGS_HIGHLIGHT_LENGTH = 220;

export interface ValidatedInningsSummaryOutput {
  valid: boolean;
  reason?: string;
  summary?: string;
  highlights?: [string, string, string];
}

const HTML_TAG_REGEX = /<[^>]*>/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_REGEX = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;
const MARKDOWN_INJECTION_REGEX = /(\[[^\]]*\]\([^)]*\)|```|\*\*|__)/;
const FORBIDDEN_UNTRACKED_REGEX =
  /\b(lbw|caught at|caught by|caught behind|clean bowled|stumped|run out|hit wicket|retired hurt|retired out|partnership|cover drive|pull shot|sweep shot|reverse sweep|hook shot|cut shot|straight drive|upper cut|flick|edged?|yorker|bouncer|full toss|slower ball|googly|doosra|maiden|hat[- ]trick|bowling speed|km\/h|mph|weather|rain|pitch report|toss|drs|umpire|super over|man of the match|player of the match|stadium|crowd|attendance|injur(?:y|ed)|world record|career best)\b/i;

const RESULT_CLAIM_REGEX = /\b(?:won\s+by\s+\d+\s+(?:wickets?|runs?)|match\s+tied)\b/i;
const PROPER_PAIR_REGEX = /\b([A-Z][a-z]{2,}\s+[A-Z][a-z]{2,})\b/g;
const ALLOWED_CAPITALIZED_PHRASES = new Set<string>([
  'first innings',
  'second innings',
  'powerplay over',
  'powerplay overs',
  'powerplay phase',
  'middle overs',
  'middle phase',
  'death overs',
  'death phase',
  'target set',
  'run rate',
  'strike rate',
  'no ball',
  'no balls',
  'total extras',
  'match tied',
  'all out',
  'highest over',
  'top batter',
  'top bowler',
  'key over',
  'final over',
  'final score',
  'economy rate',
]);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Validates AI-generated innings summary output strictly against the persisted snapshot.
 *
 * Checks:
 * - JSON structure, exact 3 non-empty highlights, max lengths, no HTML/Markdown, no untracked claims.
 * - Valid X/Y score pairs (final score/wickets, phase scores, or listed wicket-fall scores).
 * - Team-to-score attribution (bowling team cannot be attributed batting team's score).
 * - Player-to-runs and player-to-wickets attribution in the same sentence.
 * - Over-number-to-runs attribution (`Over N ... R runs`).
 * - Decimal run-rate / economy values must match snapshot rates.
 *
 * Limitation: Heuristic validation prevents common misattributions and hallucinations,
 * though it cannot mathematically guarantee zero subtle semantic errors.
 */
export function validateInningsSummaryResponse(
  rawText: string,
  snapshot: InningsStatsSnapshot,
): ValidatedInningsSummaryOutput {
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
  if (typeof obj.summary !== 'string' || !Array.isArray(obj.highlights)) {
    return { valid: false, reason: 'MISSING_REQUIRED_FIELDS' };
  }
  if (keys.some((k) => k !== 'summary' && k !== 'highlights')) {
    return { valid: false, reason: 'UNEXPECTED_FIELDS' };
  }
  if (obj.highlights.length !== 3) {
    return { valid: false, reason: 'INVALID_HIGHLIGHT_COUNT' };
  }

  const summary = obj.summary.trim().replace(/\s+/g, ' ');
  if (summary.length === 0 || summary.length > MAX_INNINGS_SUMMARY_LENGTH) {
    return { valid: false, reason: 'INVALID_SUMMARY_LENGTH' };
  }

  const highlights: string[] = [];
  for (const h of obj.highlights) {
    if (typeof h !== 'string') {
      return { valid: false, reason: 'INVALID_HIGHLIGHT_TYPE' };
    }
    const cleaned = h.trim().replace(/\s+/g, ' ');
    if (cleaned.length === 0 || cleaned.length > MAX_INNINGS_HIGHLIGHT_LENGTH) {
      return { valid: false, reason: 'INVALID_HIGHLIGHT_LENGTH' };
    }
    highlights.push(cleaned);
  }

  const allTexts = [summary, ...highlights];

  // Build allowed score pairs (final, phases, and wicket-fall scores)
  const allowedScorePairs = new Set<string>([
    `${snapshot.totalRuns}/${snapshot.wickets}`,
  ]);
  for (const w of snapshot.wicketSequence) {
    allowedScorePairs.add(`${w.scoreAfter}/${w.wicketsAfter}`);
  }
  for (const p of snapshot.phases) {
    allowedScorePairs.add(`${p.runs}/${p.wickets}`);
  }

  // Build allowed decimal values (overs, run rates, strike rates, economies)
  const allowedDecimals = new Set<string>([
    snapshot.runRate.toFixed(2),
    snapshot.runRate.toFixed(1),
    snapshot.overs,
  ]);
  for (const b of snapshot.topBatters) {
    allowedDecimals.add(b.strikeRate.toFixed(1));
    allowedDecimals.add(b.strikeRate.toFixed(2));
  }
  for (const bw of snapshot.topBowlers) {
    allowedDecimals.add(bw.economy.toFixed(2));
    allowedDecimals.add(bw.economy.toFixed(1));
    allowedDecimals.add(bw.overs);
  }
  for (const p of snapshot.phases) {
    allowedDecimals.add(p.runRate.toFixed(2));
    allowedDecimals.add(p.runRate.toFixed(1));
    allowedDecimals.add(p.overs);
  }
  for (const w of snapshot.wicketSequence) {
    allowedDecimals.add(w.overs);
  }

  const allKnownPlayers = new Map<
    string,
    { runs?: number; strikeRate?: number; wickets?: number; economy?: number }
  >();
  for (const b of snapshot.topBatters) {
    const prev = allKnownPlayers.get(b.name) ?? {};
    allKnownPlayers.set(b.name, { ...prev, runs: b.runs, strikeRate: b.strikeRate });
  }
  for (const bw of snapshot.topBowlers) {
    const prev = allKnownPlayers.get(bw.name) ?? {};
    allKnownPlayers.set(bw.name, { ...prev, wickets: bw.wickets, economy: bw.economy });
  }
  for (const w of snapshot.wicketSequence) {
    if (!allKnownPlayers.has(w.batterName)) {
      allKnownPlayers.set(w.batterName, {});
    }
    if (!allKnownPlayers.has(w.bowlerName)) {
      allKnownPlayers.set(w.bowlerName, {});
    }
  }

  const allowedNamePairs = new Set<string>(ALLOWED_CAPITALIZED_PHRASES);
  for (const name of allKnownPlayers.keys()) {
    allowedNamePairs.add(name.toLowerCase());
  }
  allowedNamePairs.add(snapshot.battingTeamName.toLowerCase());
  allowedNamePairs.add(snapshot.bowlingTeamName.toLowerCase());

  const oversByDisplay = new Map<number, number>();
  for (const o of snapshot.highestScoringOvers) {
    oversByDisplay.set(o.displayOver, o.runs);
  }

  for (const text of allTexts) {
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

    // Reject unsupported or contradicted match-result claims
    const resultMatch = text.match(RESULT_CLAIM_REGEX);
    if (resultMatch) {
      if (!snapshot.chaseResultSummary) {
        return { valid: false, reason: 'UNSUPPORTED_RESULT_CLAIM' };
      }
      if (!text.toLowerCase().includes(snapshot.chaseResultSummary.toLowerCase())) {
        return { valid: false, reason: 'UNSUPPORTED_RESULT_CLAIM' };
      }
    }

    // Reject unknown capitalized two-word names (e.g., invented players)
    for (const pairMatch of text.matchAll(PROPER_PAIR_REGEX)) {
      const candidate = pairMatch[1].toLowerCase();
      if (!allowedNamePairs.has(candidate)) {
        return { valid: false, reason: 'UNKNOWN_PLAYER_NAME' };
      }
    }

    // Validate every X/Y score pair
    for (const match of text.matchAll(/\b(\d+)\s*\/\s*(\d+)\b/g)) {
      const pair = `${Number(match[1])}/${Number(match[2])}`;
      if (!allowedScorePairs.has(pair)) {
        return { valid: false, reason: 'INVALID_SCORE_PAIR' };
      }
    }

    // Validate decimal values (overs / rates)
    for (const match of text.matchAll(/\b(\d+\.\d+)\b/g)) {
      if (!allowedDecimals.has(match[1])) {
        return { valid: false, reason: 'UNKNOWN_DECIMAL_METRIC' };
      }
    }

    // Validate per-sentence factual associations
    for (const sentence of splitSentences(text)) {
      // Prevent bowling team (name or shortName) being paired with final batting score/wickets
      const bowlTeamRe = new RegExp(
        `\\b(?:${escapeRegex(snapshot.bowlingTeamName)}|${escapeRegex(snapshot.bowlingTeamShortName)})\\b(?:\\s+\\w+){0,3}\\s+${snapshot.totalRuns}\\s*\\/\\s*${snapshot.wickets}\\b`,
        'i',
      );
      if (bowlTeamRe.test(sentence)) {
        return { valid: false, reason: 'TEAM_SCORE_MISMATCH' };
      }

      // Check player-to-runs, wickets, strike rate, and economy when a single known player is named
      const mentionedPlayers = Array.from(allKnownPlayers.entries()).filter(([name]) =>
        new RegExp(`\\b${escapeRegex(name)}\\b`, 'i').test(sentence),
      );
      if (mentionedPlayers.length === 1) {
        const [, stats] = mentionedPlayers[0];
        if (stats.runs !== undefined) {
          for (const runsMatch of sentence.matchAll(/\b(\d+)\s*(?:runs?|off\s+\d+)/gi)) {
            if (Number(runsMatch[1]) !== stats.runs) {
              return { valid: false, reason: 'PLAYER_RUNS_MISMATCH' };
            }
          }
        }
        if (stats.wickets !== undefined) {
          for (const wktsMatch of sentence.matchAll(/\b(\d+)\s*wickets?\b/gi)) {
            if (Number(wktsMatch[1]) !== stats.wickets) {
              return { valid: false, reason: 'PLAYER_WICKETS_MISMATCH' };
            }
          }
        }
        if (stats.strikeRate !== undefined) {
          for (const srMatch of sentence.matchAll(/\b(?:sr|strike\s+rate)\s*(?:of\s+)?(\d+(?:\.\d+)?)\b/gi)) {
            if (Math.abs(Number(srMatch[1]) - stats.strikeRate) > 0.15) {
              return { valid: false, reason: 'PLAYER_STRIKE_RATE_MISMATCH' };
            }
          }
        }
        if (stats.economy !== undefined) {
          for (const econMatch of sentence.matchAll(/\b(?:econ(?:omy)?)\s*(?:rate\s+)?(?:of\s+)?(\d+(?:\.\d+)?)\b/gi)) {
            if (Math.abs(Number(econMatch[1]) - stats.economy) > 0.05) {
              return { valid: false, reason: 'PLAYER_ECONOMY_MISMATCH' };
            }
          }
        }
      }

      // Check `Over N ... R runs` when N is in snapshot.highestScoringOvers
      for (const overRunsMatch of sentence.matchAll(
        /\bover\s+(\d+)\b[^.!?]{0,40}\b(\d+)\s+runs?\b/gi,
      )) {
        const displayOver = Number(overRunsMatch[1]);
        const mentionedRuns = Number(overRunsMatch[2]);
        const expectedRuns = oversByDisplay.get(displayOver);
        if (expectedRuns !== undefined && mentionedRuns !== expectedRuns) {
          return { valid: false, reason: 'OVER_RUNS_MISMATCH' };
        }
      }
    }
  }

  return {
    valid: true,
    summary,
    highlights: [highlights[0], highlights[1], highlights[2]],
  };
}
