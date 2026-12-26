import { describe, expect, it } from 'vitest';
import type { BallRecord, MatchSummary } from '../../types/match';
import type { BallWsEvent } from '../../types/realtime';
import {
  initialLiveMatchState,
  liveMatchReducer,
} from './matchStateReducer';

function makeMatch(overrides: Partial<MatchSummary> = {}): MatchSummary {
  return {
    id: 'demo',
    teamA: { id: 'ta', name: 'India', shortName: 'IND' },
    teamB: { id: 'tb', name: 'Australia', shortName: 'AUS' },
    format: 'T20',
    status: 'LIVE',
    currentCycle: 1,
    currentInningsNumber: 1,
    maxOvers: 20,
    battingTeamShortName: 'IND',
    bowlingTeamShortName: 'AUS',
    score: 4,
    wickets: 0,
    extras: 0,
    legalBalls: 1,
    overs: '0.1',
    currentRunRate: 24,
    targetRuns: null,
    requiredRunRate: null,
    latestSeq: 1,
    resultSummary: null,
    winnerTeamId: null,
    ...overrides,
  };
}

function makeBallRecord(overrides: Partial<BallRecord> = {}): BallRecord {
  return {
    matchId: 'demo',
    cycleNumber: 1,
    inningsNumber: 1,
    seq: 1,
    overNumber: 0,
    deliveryInOver: 1,
    overs: '0.1',
    batterName: 'Aarav Sharma',
    bowlerName: 'Mitchell Hale',
    outcome: 'FOUR',
    batterRuns: 4,
    extraRuns: 0,
    totalRuns: 4,
    isLegal: true,
    isWicket: false,
    scoreAfter: 4,
    wicketsAfter: 0,
    legalBallsAfter: 1,
    commentary: 'Template line for seq 1.',
    commentarySource: 'TEMPLATE',
    commentaryStatus: 'PENDING',
    commentaryUpdatedAt: '2026-12-25T10:00:00.000Z',
    createdAt: '2026-12-25T10:00:00.000Z',
    ...overrides,
  };
}

function makeBallEvent(overrides: Partial<BallWsEvent> = {}): BallWsEvent {
  return {
    type: 'ball',
    matchId: 'demo',
    cycleNumber: 1,
    inningsNumber: 1,
    seq: 2,
    overNumber: 0,
    deliveryInOver: 2,
    overs: '0.2',
    batterName: 'Aarav Sharma',
    bowlerName: 'Mitchell Hale',
    outcome: 'SIX',
    batterRuns: 6,
    extraRuns: 0,
    totalRuns: 6,
    isLegal: true,
    isWicket: false,
    scoreAfter: 10,
    wicketsAfter: 0,
    legalBallsAfter: 2,
    commentary: 'Template line for seq 2.',
    commentarySource: 'TEMPLATE',
    commentaryStatus: 'PENDING',
    commentaryUpdatedAt: '2026-12-25T10:00:03.000Z',
    createdAt: '2026-12-25T10:00:03.000Z',
    ...overrides,
  };
}

describe('liveMatchReducer', () => {
  it('initializes from REST, applies live ball updates, suppresses duplicates, and ignores stale REST snapshots', () => {
    let state = liveMatchReducer(initialLiveMatchState, {
      type: 'INIT_FROM_REST',
      match: makeMatch(),
      balls: [makeBallRecord()],
    });
    expect(state.lastSeq).toBe(1);
    expect(state.match?.score).toBe(4);

    // Apply seq 2
    state = liveMatchReducer(state, {
      type: 'APPLY_BALL',
      event: makeBallEvent(),
    });
    expect(state.lastSeq).toBe(2);
    expect(state.match?.score).toBe(10);
    expect(state.cycleBalls).toHaveLength(2);

    // Duplicate seq 2 ignored
    state = liveMatchReducer(state, {
      type: 'APPLY_BALL',
      event: makeBallEvent({ scoreAfter: 999 }),
    });
    expect(state.match?.score).toBe(10);
    expect(state.cycleBalls).toHaveLength(2);

    // Stale REST snapshot (latestSeq=1 < state.lastSeq=2) cannot overwrite newer score
    state = liveMatchReducer(state, {
      type: 'INIT_FROM_REST',
      match: makeMatch({ latestSeq: 1, score: 4 }),
      balls: [makeBallRecord()],
    });
    expect(state.match?.score).toBe(10);
    expect(state.lastSeq).toBe(2);
  });

  it('handles innings transitions and cycle rollovers without mixing old-cycle balls', () => {
    let state = liveMatchReducer(initialLiveMatchState, {
      type: 'INIT_FROM_REST',
      match: makeMatch({ latestSeq: 1, score: 150, wickets: 10, legalBalls: 120, overs: '20.0' }),
      balls: [makeBallRecord({ scoreAfter: 150, wicketsAfter: 10, legalBallsAfter: 120 })],
    });

    // Innings 2 starts -> captures first innings summary & target=151
    state = liveMatchReducer(state, {
      type: 'APPLY_BALL',
      event: makeBallEvent({
        seq: 2,
        inningsNumber: 2,
        scoreAfter: 4,
        wicketsAfter: 0,
        legalBallsAfter: 1,
        overs: '0.1',
      }),
    });
    expect(state.firstInningsSummary?.totalRuns).toBe(150);
    expect(state.targetRuns).toBe(151);
    expect(state.match?.battingTeamShortName).toBe('AUS');

    // Cycle 2 rollover clears old cycle balls and leaderboard
    state = liveMatchReducer(state, {
      type: 'SET_LEADERBOARD',
      cycleNumber: 1,
      leaderboard: [
        {
          rank: 1,
          userId: 'u1',
          name: 'Alice',
          points: 10,
          totalPredictions: 1,
          correctPredictions: 1,
          adjacentPredictions: 0,
          incorrectPredictions: 0,
        },
      ],
    });
    state = liveMatchReducer(state, {
      type: 'APPLY_BALL',
      event: makeBallEvent({
        seq: 3,
        cycleNumber: 2,
        inningsNumber: 1,
        scoreAfter: 1,
        wicketsAfter: 0,
        legalBallsAfter: 1,
        overs: '0.1',
      }),
    });
    expect(state.match?.currentCycle).toBe(2);
    expect(state.cycleBalls).toHaveLength(1);
    expect(state.firstInningsSummary).toEqual({
      battingShortName: 'IND',
      totalRuns: 1,
      wickets: 0,
      overs: '0.1',
    });
    expect(state.targetRuns).toBeNull();
    expect(state.leaderboard).toEqual([]);
  });

  it('updates commentary in place, rejects stale downgrades, and never advances lastSeq', () => {
    let state = liveMatchReducer(initialLiveMatchState, {
      type: 'INIT_FROM_REST',
      match: makeMatch(),
      balls: [makeBallRecord()],
    });

    state = liveMatchReducer(state, {
      type: 'APPLY_COMMENTARY',
      event: {
        type: 'commentary',
        matchId: 'demo',
        cycleNumber: 1,
        seq: 1,
        commentary: 'Crisp four off Mitchell Hale.',
        source: 'AI',
        updatedAt: '2026-12-25T10:00:10.000Z',
      },
    });
    expect(state.cycleBalls).toHaveLength(1);
    expect(state.cycleBalls[0].commentarySource).toBe('AI');
    expect(state.cycleBalls[0].commentary).toBe('Crisp four off Mitchell Hale.');
    expect(state.lastSeq).toBe(1);

    // Older TEMPLATE event must not downgrade AI commentary
    state = liveMatchReducer(state, {
      type: 'APPLY_COMMENTARY',
      event: {
        type: 'commentary',
        matchId: 'demo',
        cycleNumber: 1,
        seq: 1,
        commentary: 'Stale template.',
        source: 'TEMPLATE',
        updatedAt: '2026-12-25T09:59:00.000Z',
      },
    });
    expect(state.cycleBalls[0].commentarySource).toBe('AI');
    expect(state.cycleBalls[0].commentary).toBe('Crisp four off Mitchell Hale.');
  });

  it('ignores prediction_window events from future innings or different cycles ahead of scoreboard state', () => {
    let state = liveMatchReducer(initialLiveMatchState, {
      type: 'INIT_FROM_REST',
      match: makeMatch({ currentCycle: 4, currentInningsNumber: 1, latestSeq: 798 }),
      balls: [makeBallRecord({ cycleNumber: 4, inningsNumber: 1, seq: 798 })],
    });

    // Valid window for current cycle & innings accepted
    state = liveMatchReducer(state, {
      type: 'SET_PREDICTION_WINDOW',
      window: {
        type: 'prediction_window',
        matchId: 'demo',
        cycleNumber: 4,
        innings: 1,
        over: 13,
        isOpen: true,
      },
    });
    expect(state.predictionWindow?.innings).toBe(1);
    expect(state.predictionWindow?.over).toBe(13);

    // Future innings window while scoreboard is still in innings 1 must be ignored
    state = liveMatchReducer(state, {
      type: 'SET_PREDICTION_WINDOW',
      window: {
        type: 'prediction_window',
        matchId: 'demo',
        cycleNumber: 4,
        innings: 2,
        over: 5,
        isOpen: true,
      },
    });
    expect(state.predictionWindow?.innings).toBe(1);
    expect(state.predictionWindow?.over).toBe(13);

    // Future cycle window ignored until ball event rolls cycle forward
    state = liveMatchReducer(state, {
      type: 'SET_PREDICTION_WINDOW',
      window: {
        type: 'prediction_window',
        matchId: 'demo',
        cycleNumber: 5,
        innings: 1,
        over: 0,
        isOpen: true,
      },
    });
    expect(state.predictionWindow?.cycleNumber).toBe(4);
    expect(state.lastSeq).toBe(798);
  });

  it('updates scoreboard immediately while AI commentary is still pending', () => {
    let state = liveMatchReducer(initialLiveMatchState, {
      type: 'INIT_FROM_REST',
      match: makeMatch({ latestSeq: 10, score: 20, wickets: 1, legalBalls: 10, overs: '1.4' }),
      balls: [makeBallRecord({ seq: 10, scoreAfter: 20, wicketsAfter: 1, legalBallsAfter: 10 })],
    });

    state = liveMatchReducer(state, {
      type: 'APPLY_BALL',
      event: makeBallEvent({
        seq: 11,
        outcome: 'FOUR',
        batterRuns: 4,
        totalRuns: 4,
        scoreAfter: 24,
        wicketsAfter: 1,
        legalBallsAfter: 11,
        overs: '1.5',
        commentarySource: 'TEMPLATE',
        commentaryStatus: 'PENDING',
      }),
    });

    expect(state.match?.score).toBe(24);
    expect(state.match?.overs).toBe('1.5');
    expect(state.lastSeq).toBe(11);
    const added = state.cycleBalls.find((b) => b.seq === 11);
    expect(added?.commentarySource).toBe('TEMPLATE');
    expect(added?.commentaryStatus).toBe('PENDING');
  });
});
