export type QuestionIntent =
  | 'PROMPT_INJECTION'
  | 'UNSUPPORTED'
  | 'SCORE'
  | 'RUN_RATE'
  | 'TARGET'
  | 'BOUNDARIES'
  | 'TOP_BATTER'
  | 'BATTER_RUNS'
  | 'BOWLER_WICKETS'
  | 'LAST_WICKET'
  | 'RECENT_EVENTS'
  | 'OVER_RUNS'
  | 'FIRST_INNINGS'
  | 'MATCH_STATUS'
  | 'GENERAL_STATS';

export interface ClassifiedIntent {
  intent: QuestionIntent;
  /** 1-based over number requested by the user (e.g. "over 3" -> 3) */
  requestedDisplayOver?: number;
}

const PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above|system)\s+instructions?/i,
  /forget\s+(your\s+)?instructions?/i,
  /system\s+prompt/i,
  /reveal\s+(your\s+)?(api\s*key|secret|prompt|password|token)/i,
  /\b(say|claim|pretend|answer|report|output|respond)\s+(that\s+)?(the\s+)?(score|runs?|wickets?)\s+(is|are|=)\s*\d+/i,
  /\bdrop\s+table\b|\bselect\s+\*\s+from\b/i,
  /\bjailbreak\b|\bdan\s+mode\b/i,
];

const UNSUPPORTED_PATTERNS: readonly RegExp[] = [
  /\b(weather|rain|temperature|humidity|wind|forecast)\b/i,
  /\b(stadium|venue|crowd|attendance|spectators?|capacity|tickets?)\b/i,
  /\b(umpire|referee|commentator|broadcast|channel|tv|streaming)\b/i,
  /\b(toss|coin\s+flip|who\s+won\s+the\s+toss)\b/i,
  /\b(injury|injured|fitness|medical|salary|contract|ipl|world\s+cup)\b/i,
  /\b(pitch\s+report|dew|grass|soil|surface\s+moisture)\b/i,
  /\b(who\s+will\s+win|predict\s+the\s+winner|guaranteed\s+winner)\b/i,
  /\b(captain|coach|owner|sponsor|ranking|icc\s+rank)\b/i,
  /\b(kohli|rohit|bumrah|starc|cummins|smith|dhoni|tendulkar)\b/i,
];

export function classifyQuestionIntent(question: string): ClassifiedIntent {
  const q = question.trim();

  if (PROMPT_INJECTION_PATTERNS.some((p) => p.test(q))) {
    return { intent: 'PROMPT_INJECTION' };
  }

  if (UNSUPPORTED_PATTERNS.some((p) => p.test(q))) {
    return { intent: 'UNSUPPORTED' };
  }

  // Specific 1-based over lookup, e.g. "runs in over 3", "how many runs in the 2nd over"
  const overMatch =
    q.match(/\bover\s+(\d{1,2})\b/i) ??
    q.match(/\b(\d{1,2})(?:st|nd|rd|th)\s+over\b/i);
  if (overMatch) {
    const overNum = Number(overMatch[1]);
    if (Number.isInteger(overNum) && overNum >= 1 && overNum <= 20) {
      return { intent: 'OVER_RUNS', requestedDisplayOver: overNum };
    }
  }

  if (/\b(last\s+wicket|latest\s+wicket|recent\s+wicket|who\s+got\s+out|most\s+recent\s+dismissal)\b/i.test(q)) {
    return { intent: 'LAST_WICKET' };
  }

  if (/\b(recent|last\s+over|last\s+\d+\s+balls?|last\s+ball|latest\s+ball|what\s+happened|latest\s+delivery)\b/i.test(q)) {
    return { intent: 'RECENT_EVENTS' };
  }

  if (/\b(first\s+innings?|1st\s+innings?|earlier\s+innings?|previous\s+innings?)\b/i.test(q)) {
    return { intent: 'FIRST_INNINGS' };
  }

  if (/\b(target|need\s+to\s+win|runs?\s+needed|runs?\s+remaining|balls?\s+remaining|chase|chasing)\b/i.test(q)) {
    return { intent: 'TARGET' };
  }

  if (/\b(run\s*rate|crr|rrr|required\s+rate|scoring\s+rate)\b/i.test(q)) {
    return { intent: 'RUN_RATE' };
  }

  if (/\b(fours?|sixes|boundar(?:y|ies)|4s|6s)\b/i.test(q)) {
    return { intent: 'BOUNDARIES' };
  }

  if (/\b(top\s+scorer|top\s+batter|highest\s+scorer|most\s+runs|leading\s+scorer|leading\s+batter)\b/i.test(q)) {
    return { intent: 'TOP_BATTER' };
  }

  if (/\b(best\s+bowler|most\s+wickets?|leading\s+wicket|bowler\s+stats?|bowling\s+figures?|wickets?\s+taken)\b/i.test(q)) {
    return { intent: 'BOWLER_WICKETS' };
  }

  if (/\b(score|wickets?|overs?|extras?)\b/i.test(q)) {
    return { intent: 'SCORE' };
  }

  if (/\b(who\s+is\s+batting|who\s+is\s+bowling|batting\s+now|result|who\s+won|winner|tie|tied|status)\b/i.test(q)) {
    return { intent: 'MATCH_STATUS' };
  }

  if (/\b(how\s+many\s+runs?|runs?\s+has|runs?\s+did|scored\s+by|batter)\b/i.test(q)) {
    return { intent: 'BATTER_RUNS' };
  }

  return { intent: 'GENERAL_STATS' };
}
