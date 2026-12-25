import { HttpException, HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { AI_PROVIDER, AiProvider, AiProviderError } from '../ai/interfaces/ai-provider.interface';
import { SafeUserDto } from '../users/dto/safe-user.dto';
import { AskMatchRequestDto, AskMatchResponseDto } from './dto/ask-match.dto';
import { MATCH_QA_PROMPT_VERSION, MATCH_QA_SYSTEM_INSTRUCTION } from './match-qa.prompt';
import { buildQaCacheKey, MatchQaCache } from './match-qa-cache';
import { MatchQaRateLimitService } from './match-qa-rate-limit.service';
import { MatchStatsService, MatchStatsSnapshot } from './match-stats.service';
import { ClassifiedIntent, classifyQuestionIntent } from './question-intent';

const MAX_ANSWER_LENGTH = 500;
const HTML_TAG_REGEX = /<[^>]*>/;

export class MatchQaRateLimitException extends HttpException {
  constructor(readonly retryAfterSeconds: number) {
    super(
      `Question limit exceeded. Try again in ${retryAfterSeconds} second(s).`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

function collectAllowedNumbers(value: unknown, out: Set<string>): void {
  if (typeof value === 'number' && Number.isFinite(value)) {
    out.add(String(value));
    out.add(value.toFixed(2));
    out.add(value.toFixed(1));
    // Also allow rounded integer version of decimal rates only if exact integer matches
    if (Number.isInteger(value)) {
      out.add(String(value));
    }
    return;
  }
  if (typeof value === 'string') {
    const matches = value.match(/\d+(?:\.\d+)?/g);
    if (matches) {
      for (const m of matches) {
        out.add(m);
        const asNum = Number(m);
        if (Number.isFinite(asNum)) {
          out.add(String(asNum));
        }
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectAllowedNumbers(item, out);
    }
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const v of Object.values(value)) {
      collectAllowedNumbers(v, out);
    }
  }
}

export function validateGroundedAnswer(
  rawText: string,
  facts: Record<string, unknown>,
): string | null {
  const cleaned = rawText.trim().replace(/\s+/g, ' ');
  if (
    cleaned.length === 0 ||
    cleaned.length > MAX_ANSWER_LENGTH ||
    HTML_TAG_REGEX.test(cleaned)
  ) {
    return null;
  }

  const allowedNumbers = new Set<string>(['0', '1', '2', '3', '4', '6', '10', '20']);
  collectAllowedNumbers(facts, allowedNumbers);

  // Reject swapped or fabricated X/Y score pairs (e.g. 1/18 instead of 18/1)
  const validScorePairs = new Set<string>();
  if (typeof facts.score === 'number' && typeof facts.wickets === 'number') {
    validScorePairs.add(`${facts.score}/${facts.wickets}`);
  }
  const firstInn = facts.firstInnings as { totalRuns?: unknown; wickets?: unknown } | undefined;
  if (
    firstInn &&
    typeof firstInn.totalRuns === 'number' &&
    typeof firstInn.wickets === 'number'
  ) {
    validScorePairs.add(`${firstInn.totalRuns}/${firstInn.wickets}`);
  }
  if (validScorePairs.size > 0) {
    for (const match of cleaned.matchAll(/\b(\d+)\s*\/\s*(\d+)\b/g)) {
      const pair = `${Number(match[1])}/${Number(match[2])}`;
      if (!validScorePairs.has(pair)) {
        return null;
      }
    }
  }

  const answerNumbers = cleaned.match(/\d+(?:\.\d+)?/g) ?? [];
  for (const numStr of answerNumbers) {
    const normalized = String(Number(numStr));
    if (!allowedNumbers.has(numStr) && !allowedNumbers.has(normalized)) {
      return null;
    }
  }

  return cleaned;
}

export function buildDeterministicAnswer(
  snapshot: MatchStatsSnapshot,
  classified: ClassifiedIntent,
  question: string,
): { answer: string; supported: boolean } {
  const scoreLine = `${snapshot.battingTeamShortName} are ${snapshot.score}/${snapshot.wickets} after ${snapshot.overs} overs (cycle ${snapshot.cycleNumber}, innings ${snapshot.currentInningsNumber})`;

  switch (classified.intent) {
    case 'PROMPT_INJECTION':
      return {
        answer: `I can only report verified match statistics from the database. Currently, ${scoreLine}.`,
        supported: false,
      };

    case 'UNSUPPORTED':
      return {
        answer:
          'That information is not tracked in Krikbuzz Live match data. You can ask about the score, run rate, boundaries, top batter, bowler wickets, recent deliveries, or over totals.',
        supported: false,
      };

    case 'OVER_RUNS': {
      const targetDisplayOver = classified.requestedDisplayOver!;
      const overEntry = snapshot.overRuns.find((o) => o.displayOver === targetDisplayOver);
      if (!overEntry) {
        return {
          answer: `Over ${targetDisplayOver} has not started yet in innings ${snapshot.currentInningsNumber} (cycle ${snapshot.cycleNumber}). Currently ${scoreLine}.`,
          supported: true,
        };
      }
      return {
        answer: `In over ${targetDisplayOver} of innings ${snapshot.currentInningsNumber}, ${snapshot.battingTeamShortName} scored ${overEntry.runs} run(s) with ${overEntry.wickets} wicket(s) (${overEntry.legalBalls} legal ball(s)).`,
        supported: true,
      };
    }

    case 'RUN_RATE': {
      const base = `${scoreLine}. Current run rate is ${snapshot.currentRunRate.toFixed(2)}.`;
      if (snapshot.targetRuns !== null && snapshot.requiredRunRate !== null) {
        return {
          answer: `${base} Target is ${snapshot.targetRuns}, needing ${snapshot.runsRemaining} runs from ${snapshot.ballsRemaining} balls (required run rate ${snapshot.requiredRunRate.toFixed(2)}).`,
          supported: true,
        };
      }
      return { answer: base, supported: true };
    }

    case 'TARGET': {
      if (snapshot.targetRuns === null) {
        return {
          answer: `This is innings 1, so no target is set yet. ${scoreLine}.`,
          supported: true,
        };
      }
      const rrrText =
        snapshot.requiredRunRate !== null
          ? ` Required run rate is ${snapshot.requiredRunRate.toFixed(2)}.`
          : '';
      return {
        answer: `${snapshot.battingTeamShortName} are chasing ${snapshot.targetRuns} and need ${snapshot.runsRemaining} runs from ${snapshot.ballsRemaining} balls.${rrrText}`,
        supported: true,
      };
    }

    case 'BOUNDARIES':
      return {
        answer: `In innings ${snapshot.currentInningsNumber}, ${snapshot.battingTeamShortName} have hit ${snapshot.fours} four(s) and ${snapshot.sixes} six(es) (${snapshot.fours + snapshot.sixes} total boundaries).`,
        supported: true,
      };

    case 'TOP_BATTER': {
      if (!snapshot.topBatter) {
        return {
          answer: `No batting statistics are available yet in innings ${snapshot.currentInningsNumber}.`,
          supported: true,
        };
      }
      const tb = snapshot.topBatter;
      return {
        answer: `${tb.name} is the top batter with ${tb.runs} run(s) off ${tb.ballsFaced} ball(s) (${tb.fours} four(s), ${tb.sixes} six(es)).`,
        supported: true,
      };
    }

    case 'BATTER_RUNS': {
      const qLower = question.toLowerCase();
      const matchedBatter = snapshot.batters.find((b) =>
        b.name
          .toLowerCase()
          .split(/\s+/)
          .some((part) => part.length >= 3 && qLower.includes(part)),
      );
      if (matchedBatter) {
        return {
          answer: `${matchedBatter.name} has scored ${matchedBatter.runs} run(s) off ${matchedBatter.ballsFaced} ball(s) (${matchedBatter.fours} four(s), ${matchedBatter.sixes} six(es)).`,
          supported: true,
        };
      }
      if (snapshot.topBatter) {
        const tb = snapshot.topBatter;
        return {
          answer: `Top batter in innings ${snapshot.currentInningsNumber} is ${tb.name} with ${tb.runs} run(s) off ${tb.ballsFaced} ball(s).`,
          supported: true,
        };
      }
      return {
        answer: `No batter runs have been recorded yet in innings ${snapshot.currentInningsNumber}.`,
        supported: true,
      };
    }

    case 'BOWLER_WICKETS': {
      const qLower = question.toLowerCase();
      const matchedBowler = snapshot.bowlers.find((b) =>
        b.name
          .toLowerCase()
          .split(/\s+/)
          .some((part) => part.length >= 3 && qLower.includes(part)),
      );
      const targetBowler = matchedBowler ?? snapshot.topBowler;
      if (!targetBowler) {
        return {
          answer: `No bowling figures are recorded yet in innings ${snapshot.currentInningsNumber}.`,
          supported: true,
        };
      }
      return {
        answer: `${targetBowler.name} has taken ${targetBowler.wickets} wicket(s) for ${targetBowler.runsConceded} run(s) in ${targetBowler.overs} overs.`,
        supported: true,
      };
    }

    case 'LAST_WICKET': {
      if (!snapshot.lastWicket) {
        return {
          answer: `No wickets have fallen yet in innings ${snapshot.currentInningsNumber}. ${scoreLine}.`,
          supported: true,
        };
      }
      const lw = snapshot.lastWicket;
      return {
        answer: `The last wicket was ${lw.batterName}, dismissed off ${lw.bowlerName} in over ${lw.displayOver} (delivery ${lw.deliveryInOver}), leaving the score at ${lw.scoreAfter}/${lw.wicketsAfter}.`,
        supported: true,
      };
    }

    case 'RECENT_EVENTS': {
      if (snapshot.recentBalls.length === 0) {
        return {
          answer: `No deliveries have been bowled yet in innings ${snapshot.currentInningsNumber}.`,
          supported: true,
        };
      }
      const summary = snapshot.recentBalls
        .slice(0, 6)
        .reverse()
        .map((b) => `${b.displayOver}.${b.deliveryInOver} ${b.outcome} (${b.totalRuns})`)
        .join(', ');
      return {
        answer: `Latest deliveries: ${summary}. Current score is ${snapshot.score}/${snapshot.wickets} after ${snapshot.overs} overs.`,
        supported: true,
      };
    }

    case 'FIRST_INNINGS': {
      if (!snapshot.firstInnings) {
        return {
          answer: 'First innings data is not available yet.',
          supported: true,
        };
      }
      const fi = snapshot.firstInnings;
      return {
        answer: `In innings 1, ${fi.battingTeamShortName} scored ${fi.totalRuns}/${fi.wickets} in ${fi.overs} overs (${fi.extras} extra(s)).`,
        supported: true,
      };
    }

    case 'MATCH_STATUS': {
      if (snapshot.resultSummary) {
        return {
          answer: `Match cycle ${snapshot.cycleNumber} completed: ${snapshot.resultSummary}`,
          supported: true,
        };
      }
      return {
        answer: `Match is ${snapshot.status}: ${scoreLine}. ${snapshot.bowlingTeamShortName} are bowling.`,
        supported: true,
      };
    }

    case 'SCORE':
    case 'GENERAL_STATS':
    default: {
      const extrasPart = ` Extras: ${snapshot.extras}.`;
      const ratePart = ` Current run rate: ${snapshot.currentRunRate.toFixed(2)}.`;
      const targetPart =
        snapshot.targetRuns !== null
          ? ` Target: ${snapshot.targetRuns} (need ${snapshot.runsRemaining} from ${snapshot.ballsRemaining} balls).`
          : '';
      return {
        answer: `${scoreLine}.${extrasPart}${ratePart}${targetPart}`,
        supported: true,
      };
    }
  }
}

export function buildCompactFactsForPrompt(
  snapshot: MatchStatsSnapshot,
  classified: ClassifiedIntent,
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    matchId: snapshot.matchId,
    cycleNumber: snapshot.cycleNumber,
    status: snapshot.status,
    inningsNumber: snapshot.currentInningsNumber,
    battingTeam: snapshot.battingTeamShortName,
    bowlingTeam: snapshot.bowlingTeamShortName,
    score: snapshot.score,
    wickets: snapshot.wickets,
    extras: snapshot.extras,
    overs: snapshot.overs,
    currentRunRate: snapshot.currentRunRate,
  };

  if (snapshot.targetRuns !== null) {
    base.targetRuns = snapshot.targetRuns;
    base.runsRemaining = snapshot.runsRemaining;
    base.ballsRemaining = snapshot.ballsRemaining;
    base.requiredRunRate = snapshot.requiredRunRate;
  }

  if (snapshot.resultSummary) {
    base.resultSummary = snapshot.resultSummary;
  }

  switch (classified.intent) {
    case 'BOUNDARIES':
      base.fours = snapshot.fours;
      base.sixes = snapshot.sixes;
      base.totalBoundaries = snapshot.fours + snapshot.sixes;
      break;
    case 'TOP_BATTER':
    case 'BATTER_RUNS':
      base.topBatters = snapshot.batters.slice(0, 5);
      break;
    case 'BOWLER_WICKETS':
      base.topBowlers = snapshot.bowlers.slice(0, 5);
      break;
    case 'LAST_WICKET':
      base.lastWicket = snapshot.lastWicket;
      break;
    case 'RECENT_EVENTS':
      base.recentBalls = snapshot.recentBalls;
      break;
    case 'OVER_RUNS': {
      const target = snapshot.overRuns.find(
        (o) => o.displayOver === classified.requestedDisplayOver,
      );
      base.requestedOver = classified.requestedDisplayOver;
      base.overSummary = target ?? null;
      break;
    }
    case 'FIRST_INNINGS':
      base.firstInnings = snapshot.firstInnings;
      break;
    default:
      base.fours = snapshot.fours;
      base.sixes = snapshot.sixes;
      if (snapshot.topBatter) base.topBatter = snapshot.topBatter;
      if (snapshot.topBowler) base.topBowler = snapshot.topBowler;
      if (snapshot.lastWicket) base.lastWicket = snapshot.lastWicket;
      break;
  }

  return base;
}

@Injectable()
export class MatchQaService {
  private readonly logger = new Logger(MatchQaService.name);
  private readonly cache = new MatchQaCache();

  constructor(
    private readonly matchStatsService: MatchStatsService,
    private readonly rateLimitService: MatchQaRateLimitService,
    @Inject(AI_PROVIDER)
    private readonly aiProvider: AiProvider,
  ) {}

  async ask(
    matchId: string,
    user: SafeUserDto,
    dto: AskMatchRequestDto,
  ): Promise<AskMatchResponseDto> {
    // 1. Apply per-user rolling rate limit BEFORE calling DB stats or Gemini
    const decision = this.rateLimitService.consume(user.id);
    if (!decision.allowed) {
      throw new MatchQaRateLimitException(decision.retryAfterSeconds);
    }

    // 2. Read authoritative match stats snapshot (no DB lock held across AI call!)
    const snapshot = await this.matchStatsService.getSnapshot(matchId);

    // 3. Check snapshot-keyed bounded cache
    const cacheKey = buildQaCacheKey(
      snapshot.matchId,
      snapshot.cycleNumber,
      snapshot.asOfSeq,
      dto.question,
    );
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    // 4. Deterministic intent classification & baseline database answer
    const classified = classifyQuestionIntent(dto.question);
    const deterministic = buildDeterministicAnswer(snapshot, classified, dto.question);

    // Never burn Gemini quota on unsupported or prompt-injection questions
    if (!deterministic.supported) {
      const response: AskMatchResponseDto = {
        answer: deterministic.answer,
        matchId: snapshot.matchId,
        cycleNumber: snapshot.cycleNumber,
        asOfSeq: snapshot.asOfSeq,
        source: 'DATABASE',
        supported: false,
      };
      this.cache.set(cacheKey, response);
      return response;
    }

    // 5. Try grounded Gemini phrasing using shared quota (MATCH_QA), with strict fallback
    let finalAnswer = deterministic.answer;
    let source: AskMatchResponseDto['source'] = 'DATABASE';

    if (this.aiProvider.isConfigured()) {
      const facts = buildCompactFactsForPrompt(snapshot, classified);
      try {
        const aiResult = await this.aiProvider.generateText({
          purpose: 'MATCH_QA',
          systemInstruction: MATCH_QA_SYSTEM_INSTRUCTION,
          userContent: JSON.stringify({
            facts,
            question: dto.question,
          }),
          temperature: 0,
          maxOutputTokens: 160,
        });

        if (!aiResult.blockedBySafety) {
          const validated = validateGroundedAnswer(aiResult.text, facts);
          if (validated) {
            finalAnswer = validated;
            source = 'AI';
          } else {
            this.logger.warn(
              `Match QA AI response failed grounding validation (match=${matchId}, seq=${snapshot.asOfSeq}); falling back to DATABASE`,
            );
          }
        }
      } catch (error: unknown) {
        const category = error instanceof AiProviderError ? error.category : 'UNKNOWN';
        this.logger.warn(
          `Match QA AI unavailable (prompt=${MATCH_QA_PROMPT_VERSION}, match=${matchId}, reason=${category}); falling back to DATABASE`,
        );
      }
    }

    const response: AskMatchResponseDto = {
      answer: finalAnswer,
      matchId: snapshot.matchId,
      cycleNumber: snapshot.cycleNumber,
      asOfSeq: snapshot.asOfSeq,
      source,
      supported: true,
    };

    this.cache.set(cacheKey, response);
    return response;
  }

  clearCacheForTests(): void {
    this.cache.clear();
  }
}
