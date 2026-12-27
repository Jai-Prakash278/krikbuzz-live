import { DeliveryOutcome } from '../matches/enums/match.enums';
import {
  buildPlayerAnalysisCacheKey,
  PLAYER_ANALYSIS_CACHE_MAX_ENTRIES,
  PlayerAnalysisCacheService,
} from './player-analysis-cache.service';
import { buildDeterministicPlayerAnalysis } from './player-analysis-fallback';
import { InningsSummaryRateLimitService, INNINGS_SUMMARY_RATE_LIMIT_MAX_USERS } from './innings-summary-rate-limit.service';
import {
  PLAYER_ANALYSIS_RATE_LIMIT_MAX_USERS,
  PlayerAnalysisRateLimitService,
} from './player-analysis-rate-limit.service';
import { validatePlayerAnalysisResponse } from './player-analysis-validator';
import {
  attachTeamContext,
  computePlayerStatsFromBalls,
  PlayerBallFact,
} from './player-stats.calculator';

function makeBall(overrides: Partial<PlayerBallFact>): PlayerBallFact {
  return {
    seq: 1,
    inningsNumber: 1,
    batterId: 'p1',
    bowlerId: 'p2',
    outcome: DeliveryOutcome.DOT,
    batterRuns: 0,
    extraRuns: 0,
    totalRuns: 0,
    isLegal: true,
    isWicket: false,
    ...overrides,
  };
}

describe('PlayerAnalysis P13.3 (unit)', () => {
  it('calculates batting/bowling stats, NO_BALL vs WIDE, dot%, SR, economy from legal balls, and zero denominators', () => {
    const balls: PlayerBallFact[] = [
      // Batting innings 1 for p1 (against p2)
      makeBall({ seq: 1, inningsNumber: 1, batterId: 'p1', bowlerId: 'p2', outcome: DeliveryOutcome.FOUR, batterRuns: 4, totalRuns: 4 }),
      makeBall({ seq: 2, inningsNumber: 1, batterId: 'p1', bowlerId: 'p2', outcome: DeliveryOutcome.SIX, batterRuns: 6, totalRuns: 6 }),
      makeBall({ seq: 3, inningsNumber: 1, batterId: 'p1', bowlerId: 'p2', outcome: DeliveryOutcome.WIDE, extraRuns: 1, totalRuns: 1, isLegal: false }),
      makeBall({ seq: 4, inningsNumber: 1, batterId: 'p1', bowlerId: 'p2', outcome: DeliveryOutcome.NO_BALL, extraRuns: 1, totalRuns: 1, isLegal: false }),
      makeBall({ seq: 5, inningsNumber: 1, batterId: 'p1', bowlerId: 'p2', outcome: DeliveryOutcome.DOT }),
      makeBall({ seq: 6, inningsNumber: 1, batterId: 'p1', bowlerId: 'p2', outcome: DeliveryOutcome.WICKET, isWicket: true }),
      // Future ball beyond asOfSeq must be ignored!
      makeBall({ seq: 99, inningsNumber: 1, batterId: 'p1', bowlerId: 'p2', outcome: DeliveryOutcome.SIX, batterRuns: 6, totalRuns: 6 }),
      // Bowling innings 2 for p1 (against p3): 3 legal balls + 1 wide = 0.3 overs, 5 runs, 1 wicket
      makeBall({ seq: 7, inningsNumber: 2, batterId: 'p3', bowlerId: 'p1', outcome: DeliveryOutcome.DOT }),
      makeBall({ seq: 8, inningsNumber: 2, batterId: 'p3', bowlerId: 'p1', outcome: DeliveryOutcome.FOUR, batterRuns: 4, totalRuns: 4 }),
      makeBall({ seq: 9, inningsNumber: 2, batterId: 'p3', bowlerId: 'p1', outcome: DeliveryOutcome.WIDE, extraRuns: 1, totalRuns: 1, isLegal: false }),
      makeBall({ seq: 10, inningsNumber: 2, batterId: 'p3', bowlerId: 'p1', outcome: DeliveryOutcome.WICKET, isWicket: true }),
    ];

    const base = computePlayerStatsFromBalls({
      matchId: 'demo',
      cycleNumber: 2,
      inningsScope: 'match',
      asOfSeq: 10,
      player: { id: 'p1', name: 'Aarav Sharma', teamId: 'ta', teamName: 'India', teamShortName: 'IND', role: 'ALL_ROUNDER' },
      opponentTeam: { id: 'tb', name: 'Australia', shortName: 'AUS' },
      balls,
    });
    const snap = attachTeamContext(base, new Set([1]), balls);

    // Batting: 4+6=10 runs; ballsFaced = 4 legal + 1 NO_BALL = 5 (WIDE excluded); dotBalls = NO_BALL(0) + DOT(0) + WICKET(0) = 3
    expect(snap.batting).toEqual({
      didNotBat: false,
      runs: 10,
      ballsFaced: 5,
      fours: 1,
      sixes: 1,
      strikeRate: 200,
      dotBalls: 3,
      dotBallPercentage: 60,
      isOut: true,
    });

    // Bowling: 3 legal balls (0.3 overs), 5 conceded, 1 wicket, economy = 5*6/3 = 10.00
    expect(snap.bowling).toEqual({
      didNotBowl: false,
      legalBalls: 3,
      overs: '0.3',
      runsConceded: 5,
      wickets: 1,
      economy: 10,
      dotBalls: 1,
      wides: 1,
      noBalls: 0,
    });
    expect(snap.teamContext).toEqual({
      teamTotalRuns: 12,
      teamWickets: 1,
      teamOvers: '0.4',
      teamRunRate: 18,
    });

    // Bowler with ONLY wides -> didNotBowl=false, legalBalls=0, economy=0 (finite!)
    const wideOnly = computePlayerStatsFromBalls({
      matchId: 'demo',
      cycleNumber: 2,
      inningsScope: '2',
      asOfSeq: 9,
      player: { id: 'p1', name: 'Aarav Sharma', teamId: 'ta', teamName: 'India', teamShortName: 'IND', role: 'BOWLER' },
      opponentTeam: { id: 'tb', name: 'Australia', shortName: 'AUS' },
      balls: [makeBall({ seq: 9, inningsNumber: 2, batterId: 'p3', bowlerId: 'p1', outcome: DeliveryOutcome.WIDE, extraRuns: 1, totalRuns: 1, isLegal: false })],
    });
    expect(wideOnly.bowling.didNotBowl).toBe(false);
    expect(wideOnly.bowling.legalBalls).toBe(0);
    expect(wideOnly.bowling.overs).toBe('0.0');
    expect(wideOnly.bowling.economy).toBe(0);
    expect(Number.isFinite(wideOnly.bowling.economy)).toBe(true);
    expect(wideOnly.limitedSample).toBe(true);

    // Unused player -> insufficientData=true, didNotBat=true, didNotBowl=true
    const unused = computePlayerStatsFromBalls({
      matchId: 'demo',
      cycleNumber: 2,
      inningsScope: 'match',
      asOfSeq: 10,
      player: { id: 'p99', name: 'Unused Player', teamId: 'ta', teamName: 'India', teamShortName: 'IND', role: 'BATTER' },
      opponentTeam: { id: 'tb', name: 'Australia', shortName: 'AUS' },
      balls,
    });
    expect(unused.insufficientData).toBe(true);
    expect(unused.batting.didNotBat).toBe(true);
    expect(unused.bowling.didNotBowl).toBe(true);
    const emptyFb = buildDeterministicPlayerAnalysis(unused);
    expect(emptyFb.overview).toContain('No recorded batting or bowling participation');
  });

  it('validates grounded AI output and rejects cross-metric number reuse, invented claims, wrong names, HTML/Markdown, and overlong fields', () => {
    const balls: PlayerBallFact[] = [
      // p1 scores 45 off 30 balls (using 10 balls stubbed with batterRuns=4/5/etc.)
      ...Array.from({ length: 9 }, (_, i) =>
        makeBall({ seq: i + 1, inningsNumber: 1, batterId: 'p1', bowlerId: 'p2', outcome: DeliveryOutcome.FOUR, batterRuns: 4, totalRuns: 4 }),
      ),
      makeBall({ seq: 10, inningsNumber: 1, batterId: 'p1', bowlerId: 'p2', outcome: DeliveryOutcome.SINGLE, batterRuns: 1, totalRuns: 1 }),
      makeBall({ seq: 11, inningsNumber: 1, batterId: 'p1', bowlerId: 'p2', outcome: DeliveryOutcome.DOUBLE, batterRuns: 2, totalRuns: 2 }),
      makeBall({ seq: 12, inningsNumber: 1, batterId: 'p1', bowlerId: 'p2', outcome: DeliveryOutcome.SIX, batterRuns: 6, totalRuns: 6 }),
      // p1 bowls 1 over conceding 28 runs and taking 1 wicket
      ...Array.from({ length: 4 }, (_, i) =>
        makeBall({ seq: 13 + i, inningsNumber: 2, batterId: 'p3', bowlerId: 'p1', outcome: DeliveryOutcome.SIX, batterRuns: 6, totalRuns: 6 }),
      ),
      makeBall({ seq: 17, inningsNumber: 2, batterId: 'p3', bowlerId: 'p1', outcome: DeliveryOutcome.FOUR, batterRuns: 4, totalRuns: 4 }),
      makeBall({ seq: 18, inningsNumber: 2, batterId: 'p3', bowlerId: 'p1', outcome: DeliveryOutcome.WICKET, isWicket: true }),
    ];
    // batting: 9*4 + 1 + 2 + 6 = 45 runs off 12 balls (SR 375.00), 9 fours, 1 six, 0 dots
    // bowling: 28 runs conceded, 1 wicket, 1.0 overs (econ 28.00)
    const snap = attachTeamContext(
      computePlayerStatsFromBalls({
        matchId: 'demo',
        cycleNumber: 1,
        inningsScope: 'match',
        asOfSeq: 18,
        player: { id: 'p1', name: 'Aarav Sharma', teamId: 'ta', teamName: 'India', teamShortName: 'IND', role: 'ALL_ROUNDER' },
        opponentTeam: { id: 'tb', name: 'Australia', shortName: 'AUS' },
        balls,
      }),
      new Set([1]),
      balls,
    );

    // Deterministic fallback itself passes strict validation
    const fallback = buildDeterministicPlayerAnalysis(snap);
    expect(validatePlayerAnalysisResponse(JSON.stringify(fallback), snap).valid).toBe(true);

    const baseValid = {
      overview: 'Aarav Sharma scored 45 off 12 balls and conceded 28 runs for 1 wicket in 1.0 overs.',
      strengths: 'Hit 9 fours and 1 six at SR 375.00.',
      impact: 'Team total reached 45/0 against Australia.',
      areasForImprovement: 'Bowling economy stood at 28.00 across 1.0 overs.',
    };
    expect(validatePlayerAnalysisResponse(JSON.stringify(baseValid), snap).valid).toBe(true);

    // Cross-metric reuse: 28 is a valid number (runsConceded), NOT batting runs!
    expect(
      validatePlayerAnalysisResponse(
        JSON.stringify({ ...baseValid, overview: 'Aarav Sharma scored 28 runs.' }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'BATTING_RUNS_MISMATCH' });

    // Reverse cross-metric reuse: 45 is batting runs, NOT runs conceded!
    expect(
      validatePlayerAnalysisResponse(
        JSON.stringify({ ...baseValid, overview: 'Aarav Sharma conceded 45 runs.' }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'RUNS_CONCEDED_MISMATCH' });

    // Wrong wickets, SR, economy
    expect(
      validatePlayerAnalysisResponse(JSON.stringify({ ...baseValid, overview: 'Took 2 wickets.' }), snap),
    ).toMatchObject({ valid: false, reason: 'BOWLING_WICKETS_MISMATCH' });
    expect(
      validatePlayerAnalysisResponse(JSON.stringify({ ...baseValid, strengths: 'SR 28.00 was strong.' }), snap),
    ).toMatchObject({ valid: false, reason: 'STRIKE_RATE_MISMATCH' });
    expect(
      validatePlayerAnalysisResponse(JSON.stringify({ ...baseValid, areasForImprovement: 'Economy 10.00.' }), snap),
    ).toMatchObject({ valid: false, reason: 'UNKNOWN_DECIMAL_METRIC' });

    // Unexpected field, missing field, malformed JSON
    expect(
      validatePlayerAnalysisResponse(JSON.stringify({ ...baseValid, extra: 'bad' }), snap),
    ).toMatchObject({ valid: false, reason: 'UNEXPECTED_FIELDS' });
    expect(
      validatePlayerAnalysisResponse(JSON.stringify({ overview: 'x' }), snap),
    ).toMatchObject({ valid: false, reason: 'MISSING_REQUIRED_FIELDS' });
    expect(validatePlayerAnalysisResponse('not json', snap)).toMatchObject({
      valid: false,
      reason: 'MALFORMED_JSON',
    });

    // Invented name, technique, historical record, match-winning claim, HTML, Markdown, overlong
    expect(
      validatePlayerAnalysisResponse(JSON.stringify({ ...baseValid, impact: 'Better than Virat Kohli.' }), snap),
    ).toMatchObject({ valid: false, reason: 'UNTRACKED_CLAIM' });
    expect(
      validatePlayerAnalysisResponse(JSON.stringify({ ...baseValid, strengths: 'Virat Kohli impressed.' }), snap),
    ).toMatchObject({ valid: false, reason: 'UNKNOWN_PLAYER_NAME' });
    expect(
      validatePlayerAnalysisResponse(JSON.stringify({ ...baseValid, strengths: 'Played a crisp cover drive.' }), snap),
    ).toMatchObject({ valid: false, reason: 'UNTRACKED_CLAIM' });
    expect(
      validatePlayerAnalysisResponse(JSON.stringify({ ...baseValid, impact: 'Delivered a career best.' }), snap),
    ).toMatchObject({ valid: false, reason: 'UNTRACKED_CLAIM' });
    expect(
      validatePlayerAnalysisResponse(JSON.stringify({ ...baseValid, overview: '<b>45</b>' }), snap),
    ).toMatchObject({ valid: false, reason: 'HTML_FORBIDDEN' });
    expect(
      validatePlayerAnalysisResponse(JSON.stringify({ ...baseValid, overview: '**45** runs' }), snap),
    ).toMatchObject({ valid: false, reason: 'MARKDOWN_FORBIDDEN' });
    expect(
      validatePlayerAnalysisResponse(JSON.stringify({ ...baseValid, overview: 'A'.repeat(321) }), snap),
    ).toMatchObject({ valid: false, reason: 'INVALID_FIELD_LENGTH' });
  });

  it('enforces bounded FIFO cache (200), TTL expiration, and distinct snapshot keys', () => {
    const cache = new PlayerAnalysisCacheService();
    const dummyValue = (asOfSeq: number) => ({
      matchId: 'demo',
      cycleNumber: 1,
      inningsScope: 'match' as const,
      asOfSeq,
      source: 'AI' as const,
      stats: {} as never,
      analysis: { overview: 'o', strengths: 's', impact: 'i', areasForImprovement: 'a' },
    });

    const base = 1_000_000;
    const k1 = buildPlayerAnalysisCacheKey('demo', 1, 'match', 'p1', 10);
    const k2 = buildPlayerAnalysisCacheKey('demo', 1, 'match', 'p1', 11);
    const k3 = buildPlayerAnalysisCacheKey('demo', 2, 'match', 'p1', 10);
    const k4 = buildPlayerAnalysisCacheKey('demo', 1, '1', 'p1', 10);
    const k5 = buildPlayerAnalysisCacheKey('demo', 1, 'match', 'p2', 10);
    expect(new Set([k1, k2, k3, k4, k5]).size).toBe(5);

    cache.set(k1, dummyValue(10), 1000, base);
    expect(cache.get(k1, base + 500)?.asOfSeq).toBe(10);
    expect(cache.get(k1, base + 1001)).toBeNull();

    // Eviction at MAX_ENTRIES = 200
    for (let i = 0; i < PLAYER_ANALYSIS_CACHE_MAX_ENTRIES + 5; i += 1) {
      cache.set(`key-${i}`, dummyValue(i), 60_000, base);
    }
    expect(cache.size()).toBe(PLAYER_ANALYSIS_CACHE_MAX_ENTRIES);
    expect(cache.get('key-0', base)).toBeNull();
    expect(cache.get(`key-${PLAYER_ANALYSIS_CACHE_MAX_ENTRIES + 4}`, base)).not.toBeNull();
  });

  it('enforces rolling 3 requests / 60s per user across players and matches', () => {
    const limiter = new PlayerAnalysisRateLimitService();
    const base = 2_000_000;
    expect(limiter.consume('u1', base).allowed).toBe(true);
    expect(limiter.consume('u1', base + 100).allowed).toBe(true);
    expect(limiter.consume('u1', base + 200).allowed).toBe(true);
    const blocked = limiter.consume('u1', base + 300);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(limiter.consume('u2', base + 300).allowed).toBe(true);
    expect(limiter.consume('u1', base + 60_001).allowed).toBe(true);

    // Bounded memory + NO active-record eviction under saturation
    const satLimiter = new PlayerAnalysisRateLimitService();
    const satBase = base + 120_000;
    // User 'restricted-0' exhausts their 3/60s allowance
    expect(satLimiter.consume('restricted-0', satBase).allowed).toBe(true);
    expect(satLimiter.consume('restricted-0', satBase + 10).allowed).toBe(true);
    expect(satLimiter.consume('restricted-0', satBase + 20).allowed).toBe(true);
    expect(satLimiter.consume('restricted-0', satBase + 30).allowed).toBe(false);
    // Fill remaining 1999 active user slots
    for (let i = 1; i < PLAYER_ANALYSIS_RATE_LIMIT_MAX_USERS; i += 1) {
      expect(satLimiter.consume(`active-${i}`, satBase + 50).allowed).toBe(true);
    }
    expect(satLimiter.size()).toBe(PLAYER_ANALYSIS_RATE_LIMIT_MAX_USERS);
    // Saturation rejects NEW untracked user cleanly without evicting active restrictions
    const satRejected = satLimiter.consume('overflow-user', satBase + 60);
    expect(satRejected.allowed).toBe(false);
    expect(satRejected.saturated).toBe(true);
    expect(satRejected.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(satLimiter.size()).toBe(PLAYER_ANALYSIS_RATE_LIMIT_MAX_USERS);
    // Previously restricted user MUST still be restricted (no FIFO eviction bypass!)
    const stillRestricted = satLimiter.consume('restricted-0', satBase + 70);
    expect(stillRestricted.allowed).toBe(false);
    expect(stillRestricted.saturated).toBeUndefined();
    // After window expiry, expired records are pruned and new users recover cleanly
    expect(satLimiter.consume('overflow-user', satBase + 60_051).allowed).toBe(true);
    expect(satLimiter.size()).toBe(1);

    const summaryLimiter = new InningsSummaryRateLimitService();
    expect(summaryLimiter.consume('sum-restricted', satBase).allowed).toBe(true);
    expect(summaryLimiter.consume('sum-restricted', satBase + 10).allowed).toBe(true);
    expect(summaryLimiter.consume('sum-restricted', satBase + 20).allowed).toBe(true);
    for (let i = 1; i < INNINGS_SUMMARY_RATE_LIMIT_MAX_USERS; i += 1) {
      summaryLimiter.consume(`sum-active-${i}`, satBase + 50);
    }
    expect(summaryLimiter.size()).toBe(INNINGS_SUMMARY_RATE_LIMIT_MAX_USERS);
    expect(summaryLimiter.consume('sum-overflow', satBase + 60)).toMatchObject({
      allowed: false,
      saturated: true,
    });
    expect(summaryLimiter.consume('sum-restricted', satBase + 70).allowed).toBe(false);
    expect(summaryLimiter.consume('sum-overflow', satBase + 60_051).allowed).toBe(true);
    expect(summaryLimiter.size()).toBe(1);
  });
});
