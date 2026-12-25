import { InningsStatus, MatchStatus } from '../../matches/enums/match.enums';
import { PredictionBucket } from '../enums/prediction.enums';
import { calculatePredictionWindow } from './prediction-eligibility';
import { calculatePredictionPoints, runsToBucket } from './prediction-scoring';

describe('prediction-scoring (pure unit tests)', () => {
  it('maps actual runs to the exact bucket boundaries', () => {
    expect(runsToBucket(0)).toBe(PredictionBucket.ZERO_TO_FIVE);
    expect(runsToBucket(5)).toBe(PredictionBucket.ZERO_TO_FIVE);
    expect(runsToBucket(6)).toBe(PredictionBucket.SIX_TO_TEN);
    expect(runsToBucket(10)).toBe(PredictionBucket.SIX_TO_TEN);
    expect(runsToBucket(11)).toBe(PredictionBucket.ELEVEN_PLUS);
    expect(runsToBucket(36)).toBe(PredictionBucket.ELEVEN_PLUS);
  });

  it('rejects negative and non-integer actual runs', () => {
    expect(() => runsToBucket(-1)).toThrow(/Invalid actualRuns/);
    expect(() => runsToBucket(5.5)).toThrow(/Invalid actualRuns/);
  });

  it('matches all 9 cells of the required points matrix', () => {
    const matrix: Array<[PredictionBucket, PredictionBucket, 0 | 3 | 10]> = [
      [PredictionBucket.ZERO_TO_FIVE, PredictionBucket.ZERO_TO_FIVE, 10],
      [PredictionBucket.ZERO_TO_FIVE, PredictionBucket.SIX_TO_TEN, 3],
      [PredictionBucket.ZERO_TO_FIVE, PredictionBucket.ELEVEN_PLUS, 0],
      [PredictionBucket.SIX_TO_TEN, PredictionBucket.ZERO_TO_FIVE, 3],
      [PredictionBucket.SIX_TO_TEN, PredictionBucket.SIX_TO_TEN, 10],
      [PredictionBucket.SIX_TO_TEN, PredictionBucket.ELEVEN_PLUS, 3],
      [PredictionBucket.ELEVEN_PLUS, PredictionBucket.ZERO_TO_FIVE, 0],
      [PredictionBucket.ELEVEN_PLUS, PredictionBucket.SIX_TO_TEN, 3],
      [PredictionBucket.ELEVEN_PLUS, PredictionBucket.ELEVEN_PLUS, 10],
    ];

    for (const [predicted, actual, expected] of matrix) {
      expect(calculatePredictionPoints(predicted, actual)).toBe(expected);
    }
  });
});

describe('prediction-eligibility (pure unit tests)', () => {
  const base = {
    matchId: 'demo',
    matchStatus: MatchStatus.LIVE,
    cycleNumber: 1,
    maxOvers: 20,
    inningsNumber: 1,
    inningsStatus: InningsStatus.IN_PROGRESS,
    legalBalls: 0,
    deliveriesInCurrentOver: 0,
  };

  it('allows over 0 before first delivery of innings 1', () => {
    expect(calculatePredictionWindow(base)).toStrictEqual({
      matchId: 'demo',
      cycleNumber: 1,
      innings: 1,
      over: 0,
      isOpen: true,
    });
  });

  it('advances to over 1 once over 0 starts (including illegal wide/no-ball)', () => {
    expect(
      calculatePredictionWindow({ ...base, legalBalls: 0, deliveriesInCurrentOver: 1 }),
    ).toStrictEqual({
      matchId: 'demo',
      cycleNumber: 1,
      innings: 1,
      over: 1,
      isOpen: true,
    });

    expect(
      calculatePredictionWindow({ ...base, legalBalls: 3, deliveriesInCurrentOver: 3 }),
    ).toStrictEqual({
      matchId: 'demo',
      cycleNumber: 1,
      innings: 1,
      over: 1,
      isOpen: true,
    });
  });

  it('keeps over 1 open between over 0 and over 1, and locks over 1 on first wide of over 1', () => {
    expect(
      calculatePredictionWindow({ ...base, legalBalls: 6, deliveriesInCurrentOver: 0 }),
    ).toStrictEqual({
      matchId: 'demo',
      cycleNumber: 1,
      innings: 1,
      over: 1,
      isOpen: true,
    });

    expect(
      calculatePredictionWindow({ ...base, legalBalls: 6, deliveriesInCurrentOver: 1 }),
    ).toStrictEqual({
      matchId: 'demo',
      cycleNumber: 1,
      innings: 1,
      over: 2,
      isOpen: true,
    });
  });

  it('closes window during the final over (19) and on completed innings/match', () => {
    expect(
      calculatePredictionWindow({ ...base, legalBalls: 114, deliveriesInCurrentOver: 1 }),
    ).toStrictEqual({
      matchId: 'demo',
      cycleNumber: 1,
      innings: null,
      over: null,
      isOpen: false,
    });

    expect(
      calculatePredictionWindow({ ...base, inningsStatus: InningsStatus.COMPLETED }),
    ).toStrictEqual({
      matchId: 'demo',
      cycleNumber: 1,
      innings: null,
      over: null,
      isOpen: false,
    });

    expect(
      calculatePredictionWindow({ ...base, matchStatus: MatchStatus.COMPLETED }),
    ).toStrictEqual({
      matchId: 'demo',
      cycleNumber: 1,
      innings: null,
      over: null,
      isOpen: false,
    });
  });

  it('opens innings 2 over 0 when innings 2 begins and cycle 2 over 0 on rollover', () => {
    expect(
      calculatePredictionWindow({
        ...base,
        inningsNumber: 2,
        legalBalls: 0,
        deliveriesInCurrentOver: 0,
      }),
    ).toStrictEqual({
      matchId: 'demo',
      cycleNumber: 1,
      innings: 2,
      over: 0,
      isOpen: true,
    });

    expect(
      calculatePredictionWindow({
        ...base,
        cycleNumber: 2,
        inningsNumber: 1,
        legalBalls: 0,
        deliveriesInCurrentOver: 0,
      }),
    ).toStrictEqual({
      matchId: 'demo',
      cycleNumber: 2,
      innings: 1,
      over: 0,
      isOpen: true,
    });
  });
});
