import { DeliveryOutcome } from '../matches/enums/match.enums';

export const MAX_COMMENTARY_LENGTH = 240;

export interface CommentaryDeliveryFact {
  seq: number;
  cycleNumber: number;
  inningsNumber: number;
  outcome: DeliveryOutcome;
  batterName: string;
  bowlerName: string;
  batterRuns: number;
  extraRuns: number;
  totalRuns: number;
  isWicket: boolean;
  scoreAfter: number;
  wicketsAfter: number;
}

export interface ValidatedBatchCommentary {
  validBySeq: Map<number, string>;
  rejectedSeqs: number[];
}

const HTML_TAG_REGEX = /<[^>]*>/;
const UNGROUNDED_DETAIL_REGEX =
  /\b(lbw|caught at|caught by|stumped|run out|slip|gully|cover drive|pull shot|sweep shot|yorker|bouncer|googly|doosra|third umpire|drs)\b/i;

function mentionsConflictingOutcome(text: string, fact: CommentaryDeliveryFact): boolean {
  const lower = text.toLowerCase();
  if (fact.outcome === DeliveryOutcome.DOT && /\b(four|six|boundary|wide|no-ball|no ball)\b/.test(lower)) {
    return true;
  }
  if (fact.outcome === DeliveryOutcome.SINGLE && /\b(four|six|boundary|wide|no-ball|no ball)\b/.test(lower)) {
    return true;
  }
  if (fact.outcome !== DeliveryOutcome.WIDE && /\bwide\b/.test(lower)) {
    return true;
  }
  if (fact.outcome !== DeliveryOutcome.NO_BALL && /\bno[- ]ball\b/.test(lower)) {
    return true;
  }
  if (fact.outcome !== DeliveryOutcome.SIX && /\b(six runs|hits a six|maximum)\b/.test(lower)) {
    return true;
  }
  if (
    fact.outcome !== DeliveryOutcome.FOUR &&
    fact.outcome !== DeliveryOutcome.SIX &&
    /\b(four runs|hits a four|boundary)\b/.test(lower)
  ) {
    return true;
  }
  if (fact.outcome === DeliveryOutcome.SIX && /\b(four runs|hits a four)\b/.test(lower)) {
    return true;
  }
  return false;
}

function mentionsConflictingScore(text: string, scoreAfter: number, wicketsAfter: number): boolean {
  const scoreMatches = text.matchAll(/\b(\d+)\s*[/]\s*(\d+)\b/g);
  for (const match of scoreMatches) {
    const runs = Number(match[1]);
    const wkts = Number(match[2]);
    if (runs !== scoreAfter || wkts !== wicketsAfter) {
      return true;
    }
  }
  return false;
}

/**
 * Validates AI-generated batched commentary strictly against requested facts.
 * - Rejects malformed JSON or wrong top-level shape.
 * - Rejects missing, duplicate, or unknown seq entries.
 * - Rejects empty text, oversized text (>240 chars), HTML tags, or conflicting X/Y score patterns.
 */
export function validateCommentaryBatchResponse(
  rawText: string,
  expectedFacts: readonly CommentaryDeliveryFact[],
): ValidatedBatchCommentary {
  const validBySeq = new Map<number, string>();
  const rejectedSeqs: number[] = [];
  const expectedBySeq = new Map<number, CommentaryDeliveryFact>();
  for (const f of expectedFacts) {
    expectedBySeq.set(f.seq, f);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText.trim());
  } catch {
    return { validBySeq, rejectedSeqs: expectedFacts.map((f) => f.seq) };
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return { validBySeq, rejectedSeqs: expectedFacts.map((f) => f.seq) };
  }

  const commentaries = (parsed as Record<string, unknown>).commentaries;
  if (!Array.isArray(commentaries)) {
    return { validBySeq, rejectedSeqs: expectedFacts.map((f) => f.seq) };
  }

  const seenSeqs = new Set<number>();
  for (const item of commentaries) {
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.seq !== 'number' || !Number.isSafeInteger(obj.seq)) continue;

    // Ignore unknown seq or duplicate seq entries
    const fact = expectedBySeq.get(obj.seq);
    if (!fact || seenSeqs.has(obj.seq)) continue;
    seenSeqs.add(obj.seq);

    if (typeof obj.text !== 'string') {
      rejectedSeqs.push(obj.seq);
      continue;
    }

    const cleaned = obj.text.trim().replace(/\s+/g, ' ');
    if (
      cleaned.length === 0 ||
      cleaned.length > MAX_COMMENTARY_LENGTH ||
      HTML_TAG_REGEX.test(cleaned) ||
      UNGROUNDED_DETAIL_REGEX.test(cleaned) ||
      mentionsConflictingScore(cleaned, fact.scoreAfter, fact.wicketsAfter) ||
      mentionsConflictingOutcome(cleaned, fact)
    ) {
      rejectedSeqs.push(obj.seq);
      continue;
    }

    // If a wicket fell, ensure commentary reflects it; if not, reject claims of a wicket falling
    if (fact.isWicket && !/wicket|out|dismiss|fall|gone|struck/i.test(cleaned)) {
      rejectedSeqs.push(obj.seq);
      continue;
    }
    if (
      !fact.isWicket &&
      /\b(wicket falls|takes a wicket|loses a wicket|is out|dismissed|clean bowled)\b/i.test(
        cleaned,
      )
    ) {
      rejectedSeqs.push(obj.seq);
      continue;
    }

    validBySeq.set(obj.seq, cleaned);
  }

  // Account for any expected seq omitted by the model
  for (const fact of expectedFacts) {
    if (!validBySeq.has(fact.seq) && !rejectedSeqs.includes(fact.seq)) {
      rejectedSeqs.push(fact.seq);
    }
  }

  return { validBySeq, rejectedSeqs };
}
