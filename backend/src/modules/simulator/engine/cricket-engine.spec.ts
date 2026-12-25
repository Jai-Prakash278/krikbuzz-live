import { DeliveryOutcome, InningsStatus } from '../../matches/enums/match.enums';
import { applyDelivery, determineMatchResult } from './cricket-engine';
import { BALLS_PER_OVER, EngineInningsState, SquadPlayerRef } from './cricket.types';
import {
  calculateCurrentRunRate,
  calculateRequiredRunRate,
  formatOvers,
} from './cricket.utils';
import {
  DEFAULT_OUTCOME_WEIGHTS,
  DeliveryOutcomeGenerator,
} from './delivery-outcome.generator';

const squadA: SquadPlayerRef[] = Array.from({ length: 11 }, (_, i) => ({
  id: `a-${i + 1}`,
  battingOrder: i + 1,
}));

const squadB: SquadPlayerRef[] = Array.from({ length: 11 }, (_, i) => ({
  id: `b-${i + 1}`,
  battingOrder: i + 1,
}));

function baseState(overrides: Partial<EngineInningsState> = {}): EngineInningsState {
  return {
    inningsNumber: 1,
    status: InningsStatus.IN_PROGRESS,
    totalRuns: 0,
    wickets: 0,
    legalBalls: 0,
    extras: 0,
    maxLegalBalls: 120,
    targetRuns: null,
    strikerId: 'a-1',
    nonStrikerId: 'a-2',
    currentBowlerId: 'b-11',
    lastBowlerId: null,
    nextBatterIndex: 3,
    freeHitPending: false,
    deliveriesInCurrentOver: 0,
    bowlerLegalBalls: {},
    ...overrides,
  };
}

describe('Cricket Scoring Engine (pure unit tests)', () => {
  it('handles DOT, SINGLE, DOUBLE, TRIPLE, FOUR, SIX, and strike rotation correctly', () => {
    let state = baseState();

    // DOT: no runs, legal, no rotation
    let res = applyDelivery(state, DeliveryOutcome.DOT, squadA, squadB);
    expect(res.ball.totalRuns).toBe(0);
    expect(res.ball.isLegal).toBe(true);
    expect(res.nextState.strikerId).toBe('a-1');
    state = res.nextState;

    // SINGLE: 1 batter run, legal, rotates strike
    res = applyDelivery(state, DeliveryOutcome.SINGLE, squadA, squadB);
    expect(res.ball.batterRuns).toBe(1);
    expect(res.nextState.totalRuns).toBe(1);
    expect(res.nextState.strikerId).toBe('a-2');
    state = res.nextState;

    // DOUBLE: 2 batter runs, no rotation
    res = applyDelivery(state, DeliveryOutcome.DOUBLE, squadA, squadB);
    expect(res.nextState.totalRuns).toBe(3);
    expect(res.nextState.strikerId).toBe('a-2');
    state = res.nextState;

    // TRIPLE: 3 batter runs, rotates strike
    res = applyDelivery(state, DeliveryOutcome.TRIPLE, squadA, squadB);
    expect(res.nextState.totalRuns).toBe(6);
    expect(res.nextState.strikerId).toBe('a-1');
    state = res.nextState;

    // FOUR: 4 runs, no rotation
    res = applyDelivery(state, DeliveryOutcome.FOUR, squadA, squadB);
    expect(res.nextState.totalRuns).toBe(10);
    expect(res.nextState.strikerId).toBe('a-1');
    state = res.nextState;

    // SIX: 6 runs, completes over (6th legal ball), rotates strike & bowler!
    res = applyDelivery(state, DeliveryOutcome.SIX, squadA, squadB);
    expect(res.nextState.totalRuns).toBe(16);
    expect(res.nextState.legalBalls).toBe(6);
    expect(res.overCompleted).toBe(true);
    expect(res.nextState.deliveriesInCurrentOver).toBe(0);
    expect(res.nextState.strikerId).toBe('a-2');
    expect(res.nextState.lastBowlerId).toBe('b-11');
    expect(res.nextState.currentBowlerId).not.toBe('b-11');
  });

  it('handles WICKET and brings in next batter in batting order', () => {
    const res = applyDelivery(baseState(), DeliveryOutcome.WICKET, squadA, squadB);
    expect(res.ball.isWicket).toBe(true);
    expect(res.ball.isLegal).toBe(true);
    expect(res.nextState.wickets).toBe(1);
    expect(res.nextState.strikerId).toBe('a-3');
    expect(res.nextState.nextBatterIndex).toBe(4);
  });

  it('handles WIDE and NO_BALL as illegal extras and preserves free hit on WIDE', () => {
    // NO_BALL sets free hit and does not count legal ball
    const nb = applyDelivery(baseState(), DeliveryOutcome.NO_BALL, squadA, squadB);
    expect(nb.ball.isLegal).toBe(false);
    expect(nb.ball.extraRuns).toBe(1);
    expect(nb.ball.batterRuns).toBe(0);
    expect(nb.nextState.legalBalls).toBe(0);
    expect(nb.nextState.extras).toBe(1);
    expect(nb.nextState.freeHitPending).toBe(true);
    expect(nb.nextState.deliveriesInCurrentOver).toBe(1);

    // WIDE during free hit does NOT consume free hit
    const wide = applyDelivery(nb.nextState, DeliveryOutcome.WIDE, squadA, squadB);
    expect(wide.ball.isLegal).toBe(false);
    expect(wide.nextState.legalBalls).toBe(0);
    expect(wide.nextState.extras).toBe(2);
    expect(wide.nextState.freeHitPending).toBe(true);
    expect(wide.nextState.deliveriesInCurrentOver).toBe(2);

    // Ordinary wicket on free hit is rejected by the engine
    expect(() =>
      applyDelivery(wide.nextState, DeliveryOutcome.WICKET, squadA, squadB),
    ).toThrow(/free hit/i);

    // Legal DOT consumes the free hit
    const legalDot = applyDelivery(wide.nextState, DeliveryOutcome.DOT, squadA, squadB);
    expect(legalDot.nextState.legalBalls).toBe(1);
    expect(legalDot.nextState.freeHitPending).toBe(false);
  });

  it('completes first innings on 10th wicket or 120th legal ball', () => {
    const tenthWicket = applyDelivery(
      baseState({ wickets: 9, nextBatterIndex: 12 }),
      DeliveryOutcome.WICKET,
      squadA,
      squadB,
    );
    expect(tenthWicket.nextState.wickets).toBe(10);
    expect(tenthWicket.inningsCompleted).toBe(true);
    expect(tenthWicket.nextState.status).toBe(InningsStatus.COMPLETED);

    const lastBall = applyDelivery(
      baseState({ legalBalls: 119, deliveriesInCurrentOver: 5 }),
      DeliveryOutcome.SINGLE,
      squadA,
      squadB,
    );
    expect(lastBall.nextState.legalBalls).toBe(120);
    expect(lastBall.overCompleted).toBe(true);
    expect(lastBall.inningsCompleted).toBe(true);
  });

  it('rejects deliveries into completed innings or invalid negative states', () => {
    expect(() =>
      applyDelivery(
        baseState({ status: InningsStatus.COMPLETED }),
        DeliveryOutcome.DOT,
        squadA,
        squadB,
      ),
    ).toThrow(/completed innings/i);

    expect(() =>
      applyDelivery(baseState({ totalRuns: -1 }), DeliveryOutcome.DOT, squadA, squadB),
    ).toThrow(/negative/i);
  });

  it('completes second innings immediately when target is reached and computes results', () => {
    const chase = applyDelivery(
      baseState({
        inningsNumber: 2,
        targetRuns: 150,
        totalRuns: 147,
        wickets: 3,
        legalBalls: 100,
      }),
      DeliveryOutcome.FOUR,
      squadB,
      squadA,
    );
    expect(chase.inningsCompleted).toBe(true);
    expect(chase.nextState.totalRuns).toBe(151);

    const teamA = { id: 'ta', name: 'India' };
    const teamB = { id: 'tb', name: 'Australia' };

    expect(determineMatchResult(teamA, teamB, 149, 151, 3)).toStrictEqual({
      winnerTeamId: 'tb',
      resultSummary: 'Australia won by 7 wickets',
    });
    expect(determineMatchResult(teamA, teamB, 160, 148, 10)).toStrictEqual({
      winnerTeamId: 'ta',
      resultSummary: 'India won by 12 runs',
    });
    expect(determineMatchResult(teamA, teamB, 155, 155, 7)).toStrictEqual({
      winnerTeamId: null,
      resultSummary: 'Match tied',
    });
  });

  it('formats overs and computes run rates safely without NaN or Infinity', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(58)).toBe('9.4');
    expect(formatOvers(20 * BALLS_PER_OVER)).toBe('20.0');

    expect(calculateCurrentRunRate(0, 0)).toBe(0);
    expect(calculateCurrentRunRate(45, 30)).toBe(9);
    expect(calculateCurrentRunRate(50, 36)).toBe(8.33);

    expect(calculateRequiredRunRate(null, 50, 30, 120)).toBeNull();
    expect(calculateRequiredRunRate(100, 100, 90, 120)).toBe(0);
    expect(calculateRequiredRunRate(150, 140, 120, 120)).toBeNull();
    expect(calculateRequiredRunRate(160, 100, 60, 120)).toBe(6);
  });

  it('validates outcome generator weights sum to 100 and suppresses WICKET on free hit', () => {
    const sum = DEFAULT_OUTCOME_WEIGHTS.reduce((acc, w) => acc + w.weight, 0);
    expect(sum).toBe(100);

    expect(
      () => new DeliveryOutcomeGenerator([{ outcome: DeliveryOutcome.DOT, weight: 50 }]),
    ).toThrow(/100/);

    // Random value 0.92 lands in WICKET slice (weights 0..90=runs, 90..95=WICKET)
    const wicketRng = () => 0.92;
    const gen = new DeliveryOutcomeGenerator(DEFAULT_OUTCOME_WEIGHTS, wicketRng);
    expect(gen.generate(false)).toBe(DeliveryOutcome.WICKET);
    expect(gen.generate(true)).toBe(DeliveryOutcome.DOT);
  });
});
