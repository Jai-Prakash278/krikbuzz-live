import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { CommentarySource, CommentaryStatus } from '../matches/entities/ball.entity';
import { DeliveryOutcome } from '../matches/enums/match.enums';
import { BallCommittedEvent } from '../matches/events/ball-committed.event';
import { BallEventBusService } from '../matches/events/ball-event-bus.service';
import { buildDeterministicInningsSummary } from './innings-summary-fallback';
import { InningsSummaryRateLimitService } from './innings-summary-rate-limit.service';
import { validateInningsSummaryResponse } from './innings-summary-validator';
import { InningsSummaryService } from './innings-summary.service';
import { InningsSummaryWorkerService } from './innings-summary-worker.service';
import {
  aggregateInningsStatsFromBalls,
  PureBallFact,
} from './match-analytics.service';

function makeBall(overrides: Partial<PureBallFact>): PureBallFact {
  return {
    seq: 1,
    overNumber: 0,
    batterId: 'bat-1',
    batterName: 'Aarav Sharma',
    bowlerId: 'bowl-1',
    bowlerName: 'Lachlan Price',
    outcome: DeliveryOutcome.DOT,
    batterRuns: 0,
    extraRuns: 0,
    totalRuns: 0,
    isLegal: true,
    isWicket: false,
    scoreAfter: 0,
    wicketsAfter: 0,
    legalBallsAfter: 1,
    ...overrides,
  };
}

describe('MatchAnalytics P13.2 (unit)', () => {
  it('computes legal/illegal balls, no-ball balls-faced, bowling stats, phases, and highest over accurately', () => {
    const balls: PureBallFact[] = [
      makeBall({ seq: 1, overNumber: 0, outcome: DeliveryOutcome.FOUR, batterRuns: 4, totalRuns: 4, scoreAfter: 4, legalBallsAfter: 1 }),
      makeBall({ seq: 2, overNumber: 0, outcome: DeliveryOutcome.WIDE, extraRuns: 1, totalRuns: 1, isLegal: false, scoreAfter: 5, legalBallsAfter: 1 }),
      makeBall({ seq: 3, overNumber: 0, outcome: DeliveryOutcome.NO_BALL, extraRuns: 1, totalRuns: 1, isLegal: false, scoreAfter: 6, legalBallsAfter: 1 }),
      makeBall({ seq: 4, overNumber: 0, outcome: DeliveryOutcome.SIX, batterRuns: 6, totalRuns: 6, scoreAfter: 12, legalBallsAfter: 2 }),
      makeBall({ seq: 5, overNumber: 0, outcome: DeliveryOutcome.WICKET, isWicket: true, scoreAfter: 12, wicketsAfter: 1, legalBallsAfter: 3 }),
      makeBall({ seq: 6, overNumber: 6, batterId: 'bat-2', batterName: 'Rohan Verma', bowlerId: 'bowl-2', bowlerName: 'Mitchell Hale', outcome: DeliveryOutcome.DOT, scoreAfter: 12, wicketsAfter: 1, legalBallsAfter: 4 }),
      makeBall({ seq: 7, overNumber: 15, batterId: 'bat-2', batterName: 'Rohan Verma', bowlerId: 'bowl-2', bowlerName: 'Mitchell Hale', outcome: DeliveryOutcome.DOUBLE, batterRuns: 2, totalRuns: 2, scoreAfter: 14, wicketsAfter: 1, legalBallsAfter: 5 }),
    ];

    const snap = aggregateInningsStatsFromBalls({
      matchId: 'demo',
      cycleNumber: 2,
      inningsNumber: 1,
      maxOvers: 20,
      battingTeamId: 'ta',
      battingTeamName: 'India',
      battingTeamShortName: 'IND',
      bowlingTeamId: 'tb',
      bowlingTeamName: 'Australia',
      bowlingTeamShortName: 'AUS',
      totalRuns: 14,
      wickets: 1,
      legalBalls: 5,
      totalExtras: 2,
      targetRuns: null,
      firstInningsTotalRuns: null,
      balls,
    });

    expect(snap.overs).toBe('0.5');
    expect(snap.wides).toBe(1);
    expect(snap.noBalls).toBe(1);
    expect(snap.totalExtras).toBe(2);
    expect(snap.asOfSeq).toBe(7);

    // Aarav faced 3 legal + 1 NO_BALL = 4 balls (WIDE does not count)
    const aarav = snap.topBatters.find((b) => b.name === 'Aarav Sharma')!;
    expect(aarav.runs).toBe(10);
    expect(aarav.ballsFaced).toBe(4);
    expect(aarav.fours).toBe(1);
    expect(aarav.sixes).toBe(1);
    expect(aarav.isOut).toBe(true);
    expect(aarav.strikeRate).toBe(250);

    // Lachlan bowled 3 legal balls, conceded 12 (incl. wide+nb), took 1 wicket
    const lachlan = snap.topBowlers.find((b) => b.name === 'Lachlan Price')!;
    expect(lachlan.legalBalls).toBe(3);
    expect(lachlan.overs).toBe('0.3');
    expect(lachlan.runsConceded).toBe(12);
    expect(lachlan.wickets).toBe(1);
    expect(lachlan.wides).toBe(1);
    expect(lachlan.noBalls).toBe(1);
    expect(lachlan.economy).toBe(24);

    expect(snap.highestScoringOvers[0]).toMatchObject({ displayOver: 1, runs: 12, wickets: 1 });
    expect(snap.wicketSequence).toHaveLength(1);
    expect(snap.phases.map((p) => p.label)).toEqual(['powerplay', 'middle', 'death']);
  });

  it('handles zero-denominator, early chase, all-out innings, and deterministic fallback cleanly', () => {
    const emptySnap = aggregateInningsStatsFromBalls({
      matchId: 'demo',
      cycleNumber: 1,
      inningsNumber: 2,
      maxOvers: 20,
      battingTeamId: 'tb',
      battingTeamName: 'Australia',
      battingTeamShortName: 'AUS',
      bowlingTeamId: 'ta',
      bowlingTeamName: 'India',
      bowlingTeamShortName: 'IND',
      totalRuns: 0,
      wickets: 0,
      legalBalls: 0,
      totalExtras: 0,
      targetRuns: 101,
      firstInningsTotalRuns: 100,
      balls: [],
    });
    expect(emptySnap.runRate).toBe(0);
    expect(Number.isFinite(emptySnap.runRate)).toBe(true);
    const fb = buildDeterministicInningsSummary(emptySnap);
    expect(fb.highlights).toHaveLength(3);
    expect(fb.summary).toContain('Australia');

    const chaseSnap = aggregateInningsStatsFromBalls({
      matchId: 'demo',
      cycleNumber: 3,
      inningsNumber: 2,
      maxOvers: 20,
      battingTeamId: 'tb',
      battingTeamName: 'Australia',
      battingTeamShortName: 'AUS',
      bowlingTeamId: 'ta',
      bowlingTeamName: 'India',
      bowlingTeamShortName: 'IND',
      totalRuns: 105,
      wickets: 3,
      legalBalls: 90,
      totalExtras: 4,
      targetRuns: 101,
      firstInningsTotalRuns: 100,
      balls: [makeBall({ seq: 50, totalRuns: 4, batterRuns: 4, scoreAfter: 105, wicketsAfter: 3, legalBallsAfter: 90 })],
    });
    expect(chaseSnap.completionReason).toBe('TARGET_REACHED');
    expect(chaseSnap.chaseResultSummary).toBe('Australia won by 7 wickets');
  });

  it('validates grounded AI summaries and rejects wrong player-stats, swapped team scores, HTML, bad highlight counts, and invented claims', () => {
    const snap = aggregateInningsStatsFromBalls({
      matchId: 'demo',
      cycleNumber: 1,
      inningsNumber: 1,
      maxOvers: 20,
      battingTeamId: 'ta',
      battingTeamName: 'India',
      battingTeamShortName: 'IND',
      bowlingTeamId: 'tb',
      bowlingTeamName: 'Australia',
      bowlingTeamShortName: 'AUS',
      totalRuns: 14,
      wickets: 1,
      legalBalls: 6,
      totalExtras: 0,
      targetRuns: null,
      firstInningsTotalRuns: null,
      balls: [
        makeBall({ seq: 1, batterId: 'b1', batterName: 'Aarav Sharma', bowlerId: 'bw1', bowlerName: 'Lachlan Price', outcome: DeliveryOutcome.SIX, batterRuns: 6, totalRuns: 6, scoreAfter: 6, legalBallsAfter: 1 }),
        makeBall({ seq: 2, batterId: 'b2', batterName: 'Rohan Verma', bowlerId: 'bw1', bowlerName: 'Lachlan Price', outcome: DeliveryOutcome.FOUR, batterRuns: 4, totalRuns: 4, scoreAfter: 10, legalBallsAfter: 2 }),
        makeBall({ seq: 3, batterId: 'b2', batterName: 'Rohan Verma', bowlerId: 'bw1', bowlerName: 'Lachlan Price', outcome: DeliveryOutcome.FOUR, batterRuns: 4, totalRuns: 4, scoreAfter: 14, legalBallsAfter: 3 }),
        makeBall({ seq: 4, batterId: 'b1', batterName: 'Aarav Sharma', bowlerId: 'bw1', bowlerName: 'Lachlan Price', outcome: DeliveryOutcome.WICKET, isWicket: true, scoreAfter: 14, wicketsAfter: 1, legalBallsAfter: 4 }),
      ],
    });

    // Valid grounded response
    const valid = validateInningsSummaryResponse(
      JSON.stringify({
        summary: 'India posted 14/1 in 1.0 overs at 14.00 RR against Australia.',
        highlights: [
          'Rohan Verma scored 8 runs off 2 balls.',
          'Aarav Sharma scored 6 runs off 2 balls.',
          'Lachlan Price claimed 1 wicket for 14 runs.',
        ],
      }),
      snap,
    );
    expect(valid.valid).toBe(true);

    // Wrong highlight count
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({ summary: 'India posted 14/1.', highlights: ['One', 'Two'] }),
        snap,
      ).valid,
    ).toBe(false);

    // Malformed JSON
    expect(validateInningsSummaryResponse('not json', snap).valid).toBe(false);

    // Valid number 8 attributed to WRONG player (Aarav actually scored 6, Rohan scored 8!)
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({
          summary: 'India posted 14/1 in 1.0 overs.',
          highlights: [
            'Aarav Sharma scored 8 runs off 2 balls.',
            'Rohan Verma played well.',
            'Lachlan Price claimed 1 wicket.',
          ],
        }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'PLAYER_RUNS_MISMATCH' });

    // Swapped team score (Australia attributed India's 14/1)
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({
          summary: 'Australia finished on 14/1 in 1.0 overs.',
          highlights: ['One.', 'Two.', 'Three.'],
        }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'TEAM_SCORE_MISMATCH' });

    // Invented untracked claim (LBW / partnership)
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({
          summary: 'India posted 14/1 in 1.0 overs.',
          highlights: [
            'Aarav Sharma was dismissed LBW.',
            'Strong opening partnership.',
            'Over 1 produced 14 runs.',
          ],
        }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'UNTRACKED_CLAIM' });

    // HTML injection rejected
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({
          summary: 'India <b>14/1</b>.',
          highlights: ['One.', 'Two.', 'Three.'],
        }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'HTML_FORBIDDEN' });

    // Over runs mismatch (Over 1 had 14 runs, not 8)
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({
          summary: 'India posted 14/1.',
          highlights: ['Over 1 produced 8 runs.', 'Two.', 'Three.'],
        }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'OVER_RUNS_MISMATCH' });
  });

  it('enforces rolling 3 requests / 60s per user rate limit cleanly', () => {
    const limiter = new InningsSummaryRateLimitService();
    const base = 1_000_000;
    expect(limiter.consume('u1', base).allowed).toBe(true);
    expect(limiter.consume('u1', base + 1000).allowed).toBe(true);
    expect(limiter.consume('u1', base + 2000).allowed).toBe(true);
    const blocked = limiter.consume('u1', base + 3000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    // Different user unaffected
    expect(limiter.consume('u2', base + 3000).allowed).toBe(true);
    // Window expires
    expect(limiter.consume('u1', base + 60_001).allowed).toBe(true);
  });

  it('rejects extra fields, empty/long text, markdown, control chars, invented names/results, swapped scores, and wrong player SR/economy', () => {
    const snap = aggregateInningsStatsFromBalls({
      matchId: 'demo',
      cycleNumber: 1,
      inningsNumber: 1,
      maxOvers: 20,
      battingTeamId: 'ta',
      battingTeamName: 'India',
      battingTeamShortName: 'IND',
      bowlingTeamId: 'tb',
      bowlingTeamName: 'Australia',
      bowlingTeamShortName: 'AUS',
      totalRuns: 24,
      wickets: 2,
      legalBalls: 12,
      totalExtras: 0,
      targetRuns: null,
      firstInningsTotalRuns: null,
      balls: [
        makeBall({ seq: 1, overNumber: 0, batterId: 'b1', batterName: 'Aarav Sharma', bowlerId: 'bw1', bowlerName: 'Lachlan Price', outcome: DeliveryOutcome.SIX, batterRuns: 6, totalRuns: 6, scoreAfter: 6, legalBallsAfter: 1 }),
        makeBall({ seq: 2, overNumber: 0, batterId: 'b1', batterName: 'Aarav Sharma', bowlerId: 'bw1', bowlerName: 'Lachlan Price', outcome: DeliveryOutcome.DOT, scoreAfter: 6, legalBallsAfter: 2 }),
        makeBall({ seq: 3, overNumber: 0, batterId: 'b1', batterName: 'Aarav Sharma', bowlerId: 'bw1', bowlerName: 'Lachlan Price', outcome: DeliveryOutcome.DOT, scoreAfter: 6, legalBallsAfter: 3 }),
        makeBall({ seq: 4, overNumber: 0, batterId: 'b1', batterName: 'Aarav Sharma', bowlerId: 'bw1', bowlerName: 'Lachlan Price', outcome: DeliveryOutcome.WICKET, isWicket: true, scoreAfter: 6, wicketsAfter: 1, legalBallsAfter: 4 }),
        makeBall({ seq: 5, overNumber: 1, batterId: 'b2', batterName: 'Rohan Verma', bowlerId: 'bw2', bowlerName: 'Mitchell Hale', outcome: DeliveryOutcome.SIX, batterRuns: 6, totalRuns: 6, scoreAfter: 12, wicketsAfter: 1, legalBallsAfter: 5 }),
        makeBall({ seq: 6, overNumber: 1, batterId: 'b2', batterName: 'Rohan Verma', bowlerId: 'bw2', bowlerName: 'Mitchell Hale', outcome: DeliveryOutcome.SIX, batterRuns: 6, totalRuns: 6, scoreAfter: 18, wicketsAfter: 1, legalBallsAfter: 6 }),
        makeBall({ seq: 7, overNumber: 1, batterId: 'b2', batterName: 'Rohan Verma', bowlerId: 'bw2', bowlerName: 'Mitchell Hale', outcome: DeliveryOutcome.SIX, batterRuns: 6, totalRuns: 6, scoreAfter: 24, wicketsAfter: 1, legalBallsAfter: 7 }),
        makeBall({ seq: 8, overNumber: 1, batterId: 'b2', batterName: 'Rohan Verma', bowlerId: 'bw2', bowlerName: 'Mitchell Hale', outcome: DeliveryOutcome.WICKET, isWicket: true, scoreAfter: 24, wicketsAfter: 2, legalBallsAfter: 8 }),
      ],
    });
    // Aarav: 6 off 4 (SR 150.0); Rohan: 18 off 4 (SR 450.0)
    // Lachlan: 6 in 0.4 (econ 9.00); Mitchell: 18 in 0.4 (econ 27.00)

    // Deterministic fallback output itself must pass validation
    const deterministic = buildDeterministicInningsSummary(snap);
    expect(validateInningsSummaryResponse(JSON.stringify(deterministic), snap).valid).toBe(true);

    // Unexpected extra JSON property
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({ ...deterministic, extra: 'injected' }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'UNEXPECTED_FIELDS' });

    // Missing required field
    expect(
      validateInningsSummaryResponse(JSON.stringify({ summary: 'India 24/2.' }), snap),
    ).toMatchObject({ valid: false, reason: 'MISSING_REQUIRED_FIELDS' });

    // Empty highlight
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({ summary: 'India 24/2.', highlights: ['   ', 'Two.', 'Three.'] }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'INVALID_HIGHLIGHT_LENGTH' });

    // Excessively long summary & highlight
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({ summary: 'A'.repeat(401), highlights: ['One.', 'Two.', 'Three.'] }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'INVALID_SUMMARY_LENGTH' });
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({ summary: 'India 24/2.', highlights: ['A'.repeat(221), 'Two.', 'Three.'] }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'INVALID_HIGHLIGHT_LENGTH' });

    // Markdown & control char injection
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({ summary: '**India** 24/2.', highlights: ['One.', 'Two.', 'Three.'] }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'MARKDOWN_FORBIDDEN' });
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({ summary: 'India 24/2.\u0000', highlights: ['One.', 'Two.', 'Three.'] }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'INVALID_CONTROL_CHAR' });

    // Invented player name
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({ summary: 'India 24/2.', highlights: ['Virat Kohli batted well.', 'Two.', 'Three.'] }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'UNKNOWN_PLAYER_NAME' });

    // Invented dismissal types, shot techniques, hat-trick
    for (const claim of [
      'Dismissed caught behind.',
      'Hit a crisp cover drive.',
      'Missed a quick run out.',
      'Bowled a sharp yorker.',
      'Claimed a maiden over.',
      'Completed a hat-trick.',
    ]) {
      expect(
        validateInningsSummaryResponse(
          JSON.stringify({ summary: 'India 24/2.', highlights: [claim, 'Two.', 'Three.'] }),
          snap,
        ),
      ).toMatchObject({ valid: false, reason: 'UNTRACKED_CLAIM' });
    }

    // Swapped score/wicket pair
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({ summary: 'India posted 2/24.', highlights: ['One.', 'Two.', 'Three.'] }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'INVALID_SCORE_PAIR' });

    // Valid decimal attributed to WRONG batter (Aarav SR is 150.0, Rohan SR is 450.0)
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({
          summary: 'India posted 24/2.',
          highlights: ['Aarav Sharma batted at SR 450.0.', 'Two.', 'Three.'],
        }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'PLAYER_STRIKE_RATE_MISMATCH' });

    // Valid decimal attributed to WRONG bowler (Lachlan econ is 9.00, Mitchell econ is 27.00)
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({
          summary: 'India posted 24/2.',
          highlights: ['Lachlan Price finished with economy 27.00.', 'Two.', 'Three.'],
        }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'PLAYER_ECONOMY_MISMATCH' });

    // Unsupported result claim in innings 1
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({
          summary: 'India won by 8 wickets.',
          highlights: ['One.', 'Two.', 'Three.'],
        }),
        snap,
      ),
    ).toMatchObject({ valid: false, reason: 'UNSUPPORTED_RESULT_CLAIM' });

    // Contradicted result claim in innings 2
    const inn2Snap = aggregateInningsStatsFromBalls({
      matchId: 'demo',
      cycleNumber: 1,
      inningsNumber: 2,
      maxOvers: 20,
      battingTeamId: 'tb',
      battingTeamName: 'Australia',
      battingTeamShortName: 'AUS',
      bowlingTeamId: 'ta',
      bowlingTeamName: 'India',
      bowlingTeamShortName: 'IND',
      totalRuns: 100,
      wickets: 10,
      legalBalls: 110,
      totalExtras: 0,
      targetRuns: 101,
      firstInningsTotalRuns: 100,
      balls: [],
    });
    expect(inn2Snap.completionReason).toBe('ALL_OUT');
    expect(inn2Snap.chaseResultSummary).toBe('Match tied');
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({
          summary: 'Australia won by 2 wickets.',
          highlights: ['One.', 'Two.', 'Three.'],
        }),
        inn2Snap,
      ),
    ).toMatchObject({ valid: false, reason: 'UNSUPPORTED_RESULT_CLAIM' });
    expect(
      validateInningsSummaryResponse(
        JSON.stringify({
          summary: 'Australia finished 100/10. Match tied.',
          highlights: ['One.', 'Two.', 'Three.'],
        }),
        inn2Snap,
      ).valid,
    ).toBe(true);
  });

  it('bounds worker auto concurrency, isolates listener failures, and cleans up timers/subscriptions on destroy', async () => {
    const ballEventBus = new BallEventBusService();
    let releaseFirst!: () => void;
    const firstBlocked = new Promise<void>((r) => {
      releaseFirst = r;
    });
    let calls = 0;

    const summaryService = {
      handleCompletedInningsAuto: jest.fn(async (_m: string, _c: number, inn: number) => {
        calls += 1;
        if (inn === 1) {
          await firstBlocked;
          throw new Error('simulated worker failure');
        }
        await firstBlocked;
      }),
    } as unknown as InningsSummaryService;

    const configService = {
      getOrThrow: jest.fn().mockReturnValue({
        inningsSummaryEnabled: true,
        inningsSummaryPollIntervalMs: 60_000,
        inningsSummaryMaxAgeMs: 300_000,
        inningsSummaryLeaseMs: 30_000,
        inningsSummaryRecoveryBatchSize: 5,
      }),
    } as unknown as ConfigService;

    const dataSource = {
      query: jest.fn().mockResolvedValue([]),
    } as unknown as DataSource;

    const worker = new InningsSummaryWorkerService(
      dataSource,
      configService,
      ballEventBus,
      summaryService,
    );
    worker.onModuleInit();
    await new Promise<void>((r) => setTimeout(r, 20));

    const makeEvt = (
      seq: number,
      inningsNumber: number,
      inningsCompleted: boolean,
      cycleNumber: number = 1,
    ): BallCommittedEvent => ({
      type: 'ball',
      matchId: 'demo',
      cycleNumber,
      inningsNumber,
      seq,
      overNumber: 19,
      deliveryInOver: 6,
      overCompleted: true,
      inningsCompleted,
      matchCompleted: false,
      committedAt: new Date().toISOString(),
      ball: {
        id: `b-${seq}`,
        matchId: 'demo',
        cycleNumber,
        inningsNumber,
        seq,
        overNumber: 19,
        deliveryInOver: 6,
        overs: '20.0',
        batterId: 'p1',
        batterName: 'Aarav Sharma',
        bowlerId: 'p2',
        bowlerName: 'Lachlan Price',
        outcome: DeliveryOutcome.DOT,
        batterRuns: 0,
        extraRuns: 0,
        totalRuns: 0,
        isLegal: true,
        isWicket: false,
        scoreAfter: 100,
        wicketsAfter: 5,
        legalBallsAfter: 120,
        commentary: 'Dot.',
        commentarySource: CommentarySource.TEMPLATE,
        commentaryStatus: CommentaryStatus.PENDING,
        commentaryModel: null,
        commentaryUpdatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      },
      match: {} as BallCommittedEvent['match'],
    });

    // Non-completed delivery ignored
    worker.handleBallCommitted(makeEvt(1, 1, false));
    expect(calls).toBe(0);

    // Trigger 3 rapid completed innings; maxConcurrentAutoTasks = 2 defers the 3rd
    worker.handleBallCommitted(makeEvt(120, 1, true));
    worker.handleBallCommitted(makeEvt(240, 2, true));
    worker.handleBallCommitted(makeEvt(360, 1, true));
    expect(calls).toBe(2);

    // Shutdown releases wait safely without unhandled rejection
    releaseFirst();
    await worker.onModuleDestroy();

    // Bus subscription removed after destroy
    ballEventBus.publish(makeEvt(480, 1, true, 2));
    expect(calls).toBe(2);
  });
});
