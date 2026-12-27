import { describe, expect, it } from 'vitest';
import {
  computeWormChartGeometry,
  initialWormChartState,
  MAX_WORM_BUFFER,
  mergeInningsSummaryUpdate,
  wormChartReducer,
  type WormTeamMeta,
} from './wormChartReducer';
import type { BallRecord } from '../../types/match';
import type { WormChartResponse } from '../../types/analytics';
import { isInningsSummaryWsEvent } from '../../types/realtime';

const TEAM_META: WormTeamMeta = {
  teamAId: 'ta',
  teamAShortName: 'IND',
  teamBId: 'tb',
  teamBShortName: 'AUS',
  maxOvers: 20,
};

function makeBall(overrides: Partial<BallRecord>): BallRecord {
  return {
    matchId: 'demo',
    cycleNumber: 1,
    inningsNumber: 1,
    seq: 1,
    overNumber: 0,
    deliveryInOver: 1,
    overs: '0.1',
    batterName: 'Aarav Sharma',
    bowlerName: 'Lachlan Price',
    outcome: 'SINGLE',
    batterRuns: 1,
    extraRuns: 0,
    totalRuns: 1,
    isLegal: true,
    isWicket: false,
    scoreAfter: 1,
    wicketsAfter: 0,
    legalBallsAfter: 1,
    commentary: '1 run.',
    commentarySource: 'TEMPLATE',
    commentaryStatus: 'PENDING',
    createdAt: '2026-12-27T10:00:00.000Z',
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<WormChartResponse>): WormChartResponse {
  return {
    matchId: 'demo',
    cycleNumber: 1,
    maxOvers: 20,
    asOfSeq: 1,
    innings: [
      {
        inningsNumber: 1,
        battingTeamId: 'ta',
        battingTeamShortName: 'IND',
        status: 'IN_PROGRESS',
        targetRuns: null,
        score: 4,
        wickets: 0,
        legalBalls: 1,
        overs: '0.1',
        points: [
          {
            seq: null,
            legalBalls: 0,
            overs: '0.0',
            runs: 0,
            wickets: 0,
            isWicket: false,
            isLegal: null,
            outcome: null,
            batterName: null,
            bowlerName: null,
          },
          {
            seq: 1,
            legalBalls: 1,
            overs: '0.1',
            runs: 4,
            wickets: 0,
            isWicket: false,
            isLegal: true,
            outcome: 'FOUR',
            batterName: 'Aarav Sharma',
            bowlerName: 'Lachlan Price',
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe('wormChartReducer & geometry (P13.5)', () => {
  it('buffers live balls received while REST snapshot loads, deduplicates by seq, and merges in ascending order', () => {
    let state = wormChartReducer(initialWormChartState, {
      type: 'START_LOAD',
      matchId: 'demo',
      cycleNumber: 1,
      maxOvers: 20,
    });

    // Balls 1 (will be in snapshot), 3 and 2 (arrived out of order while loading)
    state = wormChartReducer(state, {
      type: 'APPLY_LIVE_BALL',
      ball: makeBall({ seq: 1, scoreAfter: 4, legalBallsAfter: 1, outcome: 'FOUR' }),
      teamMeta: TEAM_META,
    });
    state = wormChartReducer(state, {
      type: 'APPLY_LIVE_BALL',
      ball: makeBall({ seq: 3, scoreAfter: 6, legalBallsAfter: 1, isLegal: false, outcome: 'WIDE' }),
      teamMeta: TEAM_META,
    });
    state = wormChartReducer(state, {
      type: 'APPLY_LIVE_BALL',
      ball: makeBall({ seq: 2, scoreAfter: 5, legalBallsAfter: 1, isLegal: false, outcome: 'NO_BALL' }),
      teamMeta: TEAM_META,
    });

    state = wormChartReducer(state, {
      type: 'APPLY_REST_SNAPSHOT',
      snapshot: makeSnapshot({ asOfSeq: 1 }),
      teamMeta: TEAM_META,
    });

    expect(state.asOfSeq).toBe(3);
    expect(state.innings[0].points.map((p) => p.seq)).toEqual([null, 1, 2, 3]);
    expect(state.innings[0].score).toBe(6);
    expect(state.innings[0].legalBalls).toBe(1);
    expect(state.buffer).toHaveLength(0);

    // Duplicate ball ignored
    const afterDup = wormChartReducer(state, {
      type: 'APPLY_LIVE_BALL',
      ball: makeBall({ seq: 2, scoreAfter: 99 }),
      teamMeta: TEAM_META,
    });
    expect(afterDup.innings[0].score).toBe(6);

    // Stale REST snapshot ignored
    const afterStale = wormChartReducer(state, {
      type: 'APPLY_REST_SNAPSHOT',
      snapshot: makeSnapshot({ asOfSeq: 1 }),
      teamMeta: TEAM_META,
    });
    expect(afterStale.asOfSeq).toBe(3);
  });

  it('creates innings 2 series on first innings-2 ball, detects early chase completion, and isolates historical cycles', () => {
    let state = wormChartReducer(initialWormChartState, {
      type: 'START_LOAD',
      matchId: 'demo',
      cycleNumber: 1,
    });
    state = wormChartReducer(state, {
      type: 'APPLY_REST_SNAPSHOT',
      snapshot: makeSnapshot({ asOfSeq: 1 }),
      teamMeta: TEAM_META,
    });

    // Wrong cycle ignored (historical isolation)
    const wrongCycle = wormChartReducer(state, {
      type: 'APPLY_LIVE_BALL',
      ball: makeBall({ cycleNumber: 2, seq: 10, scoreAfter: 6 }),
      teamMeta: TEAM_META,
    });
    expect(wrongCycle.asOfSeq).toBe(1);

    // First innings 2 ball marks innings 1 COMPLETED and creates AUS series targeting 5
    state = wormChartReducer(state, {
      type: 'APPLY_LIVE_BALL',
      ball: makeBall({
        inningsNumber: 2,
        seq: 2,
        scoreAfter: 6,
        legalBallsAfter: 1,
        outcome: 'SIX',
        batterName: 'Callum Reid',
      }),
      teamMeta: TEAM_META,
    });

    expect(state.innings).toHaveLength(2);
    expect(state.innings[0].status).toBe('COMPLETED');
    expect(state.innings[1]).toMatchObject({
      battingTeamShortName: 'AUS',
      targetRuns: 5,
      score: 6,
      legalBalls: 1,
      status: 'COMPLETED',
    });
  });

  it('flags needsResync when loading buffer exceeds safe capacity', () => {
    let state = wormChartReducer(initialWormChartState, {
      type: 'START_LOAD',
      matchId: 'demo',
      cycleNumber: 1,
    });
    for (let i = 1; i <= MAX_WORM_BUFFER + 1; i += 1) {
      state = wormChartReducer(state, {
        type: 'APPLY_LIVE_BALL',
        ball: makeBall({ seq: i, scoreAfter: i, legalBallsAfter: i }),
        teamMeta: TEAM_META,
      });
    }
    expect(state.needsResync).toBe(true);
    expect(state.buffer.length).toBeLessThanOrEqual(MAX_WORM_BUFFER);
  });

  it('computes safe axis ticks for zero-score and custom maxOvers without NaN', () => {
    const geoZero = computeWormChartGeometry(20, []);
    expect(geoZero.maxLegalBalls).toBe(120);
    expect(geoZero.maxRuns).toBeGreaterThan(0);
    expect(geoZero.yTicks.every(Number.isFinite)).toBe(true);
    expect(geoZero.xTicks.map((t) => t.label)).toEqual(['0', '5', '10', '15', '20']);

    const geoShort = computeWormChartGeometry(6, []);
    expect(geoShort.maxLegalBalls).toBe(36);
    expect(geoShort.xTicks[geoShort.xTicks.length - 1].legalBalls).toBe(36);
  });

  it('validates innings_summary WS events and prevents downgrading GENERATED/AI to TEMPLATE', () => {
    const validEvt = {
      type: 'innings_summary',
      matchId: 'demo',
      cycleNumber: 1,
      inningsNumber: 1,
      asOfSeq: 120,
      status: 'FALLBACK',
      source: 'TEMPLATE',
      summary: 'Older fallback',
      highlights: ['A', 'B', 'C'],
      updatedAt: '2026-12-27T10:05:00.000Z',
    };
    expect(isInningsSummaryWsEvent(validEvt)).toBe(true);
    expect(isInningsSummaryWsEvent({ ...validEvt, highlights: ['A', 'B'] })).toBe(false);

    const existing = {
      matchId: 'demo',
      cycleNumber: 1,
      summaries: [
        {
          matchId: 'demo',
          cycleNumber: 1,
          inningsNumber: 1,
          asOfSeq: 120,
          status: 'GENERATED' as const,
          source: 'AI' as const,
          summary: 'Real AI summary',
          highlights: ['One', 'Two', 'Three'] as [string, string, string],
          statsSnapshot: {
            runRate: 8,
            totalRuns: 160,
            wickets: 5,
            overs: '20.0',
            totalExtras: 4,
            wides: 2,
            noBalls: 2,
            battingTeamName: 'India',
            battingTeamShortName: 'IND',
            bowlingTeamName: 'Australia',
            bowlingTeamShortName: 'AUS',
            completionReason: 'OVERS_COMPLETED' as const,
            targetRuns: null,
            chaseResultSummary: null,
          },
          generatedAt: '2026-12-27T10:04:00.000Z',
          updatedAt: '2026-12-27T10:04:00.000Z',
        },
      ],
    };

    // Fallback event MUST NOT downgrade existing GENERATED/AI summary even with newer timestamp
    const afterDowngradeAttempt = mergeInningsSummaryUpdate(
      existing,
      validEvt as Extract<typeof validEvt, never>,
    );
    expect(afterDowngradeAttempt?.summaries[0].source).toBe('AI');
    expect(afterDowngradeAttempt?.summaries[0].summary).toBe('Real AI summary');
  });
});
