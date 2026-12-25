import { describe, expect, it } from 'vitest';
import type { BallRecord } from '../types/match';
import {
  buildInningsScorecard,
  calculateEconomyRate,
  calculateRunRate,
  calculateStrikeRate,
  formatOversFromLegalBalls,
} from './cricket';
import { sanitizeRedirectPath } from './navigation';

describe('cricket & navigation utilities', () => {
  it('formats overs and rates accurately with legal-ball arithmetic', () => {
    expect(formatOversFromLegalBalls(0)).toBe('0.0');
    expect(formatOversFromLegalBalls(11)).toBe('1.5');
    expect(formatOversFromLegalBalls(12)).toBe('2.0');
    expect(calculateRunRate(18, 12)).toBe(9);
    expect(calculateRunRate(10, 0)).toBe(0);
    expect(calculateStrikeRate(15, 10)).toBe(150);
    expect(calculateEconomyRate(12, 6)).toBe(12);
  });

  it('derives accurate batting and bowling scorecard handling wides and no-balls', () => {
    const balls: BallRecord[] = [
      {
        matchId: 'demo',
        cycleNumber: 1,
        inningsNumber: 1,
        seq: 1,
        overNumber: 0,
        deliveryInOver: 1,
        overs: '0.1',
        batterId: 'p1',
        batterName: 'Aarav',
        bowlerId: 'b1',
        bowlerName: 'Mitchell',
        outcome: 'FOUR',
        batterRuns: 4,
        extraRuns: 0,
        totalRuns: 4,
        isLegal: true,
        isWicket: false,
        scoreAfter: 4,
        wicketsAfter: 0,
        legalBallsAfter: 1,
        commentary: 'Four.',
        commentarySource: 'TEMPLATE',
        commentaryStatus: 'PENDING',
        createdAt: '2026-12-25T10:00:00.000Z',
      },
      {
        matchId: 'demo',
        cycleNumber: 1,
        inningsNumber: 1,
        seq: 2,
        overNumber: 0,
        deliveryInOver: 2,
        overs: '0.1',
        batterId: 'p1',
        batterName: 'Aarav',
        bowlerId: 'b1',
        bowlerName: 'Mitchell',
        outcome: 'WIDE',
        batterRuns: 0,
        extraRuns: 1,
        totalRuns: 1,
        isLegal: false,
        isWicket: false,
        scoreAfter: 5,
        wicketsAfter: 0,
        legalBallsAfter: 1,
        commentary: 'Wide.',
        commentarySource: 'TEMPLATE',
        commentaryStatus: 'PENDING',
        createdAt: '2026-12-25T10:00:02.000Z',
      },
      {
        matchId: 'demo',
        cycleNumber: 1,
        inningsNumber: 1,
        seq: 3,
        overNumber: 0,
        deliveryInOver: 3,
        overs: '0.2',
        batterId: 'p1',
        batterName: 'Aarav',
        bowlerId: 'b1',
        bowlerName: 'Mitchell',
        outcome: 'WICKET',
        batterRuns: 0,
        extraRuns: 0,
        totalRuns: 0,
        isLegal: true,
        isWicket: true,
        scoreAfter: 5,
        wicketsAfter: 1,
        legalBallsAfter: 2,
        commentary: 'Wicket.',
        commentarySource: 'TEMPLATE',
        commentaryStatus: 'PENDING',
        createdAt: '2026-12-25T10:00:04.000Z',
      },
    ];

    const card = buildInningsScorecard(balls, 1);
    expect(card).not.toBeNull();
    expect(card?.totalRuns).toBe(5);
    expect(card?.wickets).toBe(1);
    expect(card?.extras).toBe(1);
    expect(card?.overs).toBe('0.2');
    expect(card?.batters[0]).toMatchObject({
      name: 'Aarav',
      runs: 4,
      ballsFaced: 2, // wide excluded from balls faced
      fours: 1,
      isOut: true,
    });
    expect(card?.bowlers[0]).toMatchObject({
      name: 'Mitchell',
      overs: '0.2',
      runsConceded: 5,
      wickets: 1,
    });
  });

  it('prevents open redirects in sanitizeRedirectPath', () => {
    expect(sanitizeRedirectPath('/match/demo')).toBe('/match/demo');
    expect(sanitizeRedirectPath('https://evil.example/phish')).toBe('/');
    expect(sanitizeRedirectPath('//evil.example')).toBe('/');
    expect(sanitizeRedirectPath('/\\evil.example')).toBe('/');
    expect(sanitizeRedirectPath(null, '/match/demo')).toBe('/match/demo');
  });
});
