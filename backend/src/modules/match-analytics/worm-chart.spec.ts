import { DeliveryOutcome, InningsStatus } from '../matches/enums/match.enums';
import {
  buildWormChartResponse,
  WormBallFact,
  WormInningsMeta,
} from './worm-chart.builder';

describe('WormChartBuilder P13.4 (unit)', () => {
  const playerNames = new Map<string, string>([
    ['b1', 'Aarav Sharma'],
    ['b2', 'Rohan Verma'],
    ['bw1', 'Lachlan Price'],
    ['bw2', 'Mitchell Hale'],
  ]);

  function makeInnings(overrides: Partial<WormInningsMeta>): WormInningsMeta {
    return {
      inningsNumber: 1,
      battingTeamId: 'ta',
      battingTeamShortName: 'IND',
      status: InningsStatus.IN_PROGRESS,
      targetRuns: null,
      totalRuns: 0,
      wickets: 0,
      legalBalls: 0,
      ...overrides,
    };
  }

  function makeBall(overrides: Partial<WormBallFact>): WormBallFact {
    return {
      seq: 1,
      inningsNumber: 1,
      batterId: 'b1',
      bowlerId: 'bw1',
      outcome: DeliveryOutcome.DOT,
      isLegal: true,
      isWicket: false,
      scoreAfter: 0,
      wicketsAfter: 0,
      legalBallsAfter: 1,
      ...overrides,
    };
  }

  it('builds synthetic origin point, handles illegal deliveries at identical legalBalls, all scoring outcomes, wickets, and preserves unique seq', () => {
    const balls: WormBallFact[] = [
      // Consecutive illegal deliveries at start (legalBalls stays 0!)
      makeBall({ seq: 101, outcome: DeliveryOutcome.WIDE, isLegal: false, scoreAfter: 1, wicketsAfter: 0, legalBallsAfter: 0 }),
      makeBall({ seq: 102, outcome: DeliveryOutcome.NO_BALL, isLegal: false, scoreAfter: 2, wicketsAfter: 0, legalBallsAfter: 0 }),
      // Normal scoring outcomes
      makeBall({ seq: 103, outcome: DeliveryOutcome.DOT, scoreAfter: 2, wicketsAfter: 0, legalBallsAfter: 1 }),
      makeBall({ seq: 104, outcome: DeliveryOutcome.SINGLE, scoreAfter: 3, wicketsAfter: 0, legalBallsAfter: 2 }),
      makeBall({ seq: 105, outcome: DeliveryOutcome.DOUBLE, scoreAfter: 5, wicketsAfter: 0, legalBallsAfter: 3 }),
      makeBall({ seq: 106, outcome: DeliveryOutcome.TRIPLE, scoreAfter: 8, wicketsAfter: 0, legalBallsAfter: 4 }),
      makeBall({ seq: 107, outcome: DeliveryOutcome.FOUR, scoreAfter: 12, wicketsAfter: 0, legalBallsAfter: 5 }),
      makeBall({ seq: 108, outcome: DeliveryOutcome.SIX, scoreAfter: 18, wicketsAfter: 0, legalBallsAfter: 6 }),
      // Consecutive wickets at different legal balls + an illegal delivery + wicket sharing same legalBalls
      makeBall({ seq: 109, outcome: DeliveryOutcome.WICKET, isWicket: true, scoreAfter: 18, wicketsAfter: 1, legalBallsAfter: 7 }),
      makeBall({ seq: 110, outcome: DeliveryOutcome.WIDE, isLegal: false, scoreAfter: 19, wicketsAfter: 1, legalBallsAfter: 7 }),
      makeBall({ seq: 111, batterId: 'b2', outcome: DeliveryOutcome.WICKET, isWicket: true, scoreAfter: 19, wicketsAfter: 2, legalBallsAfter: 8 }),
      // Final delivery out of input order to verify seq sorting
    ];
    const shuffled = [balls[5], balls[0], balls[10], balls[2], balls[1], balls[3], balls[4], balls[6], balls[7], balls[8], balls[9]];

    const res = buildWormChartResponse({
      matchId: 'demo',
      cycleNumber: 3,
      maxOvers: 20,
      inningsRows: [
        makeInnings({
          inningsNumber: 1,
          status: InningsStatus.COMPLETED,
          totalRuns: 19,
          wickets: 2,
          legalBalls: 8,
        }),
      ],
      balls: shuffled,
      playerNameById: playerNames,
    });

    expect(res.matchId).toBe('demo');
    expect(res.cycleNumber).toBe(3);
    expect(res.maxOvers).toBe(20);
    expect(res.asOfSeq).toBe(111);
    expect(res.innings).toHaveLength(1);

    const inn = res.innings[0];
    expect(inn.overs).toBe('1.2');
    // 1 origin + 11 actual deliveries = 12 points; NO padding to 120 balls!
    expect(inn.points).toHaveLength(12);

    // Synthetic origin uses seq: null
    expect(inn.points[0]).toEqual({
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
    });

    // Consecutive illegal deliveries share legalBalls=0 with increasing score
    expect(inn.points[1]).toMatchObject({ seq: 101, legalBalls: 0, overs: '0.0', runs: 1, isLegal: false, outcome: DeliveryOutcome.WIDE });
    expect(inn.points[2]).toMatchObject({ seq: 102, legalBalls: 0, overs: '0.0', runs: 2, isLegal: false, outcome: DeliveryOutcome.NO_BALL });

    // Delivery 109 shares legalBalls=7 with wide 110; unique seq preserved
    expect(inn.points[9]).toMatchObject({ seq: 109, legalBalls: 7, overs: '1.1', runs: 18, wickets: 1, isWicket: true, batterName: 'Aarav Sharma', bowlerName: 'Lachlan Price' });
    expect(inn.points[10]).toMatchObject({ seq: 110, legalBalls: 7, overs: '1.1', runs: 19, wickets: 1, isWicket: false, isLegal: false });
    expect(inn.points[11]).toMatchObject({ seq: 111, legalBalls: 8, overs: '1.2', runs: 19, wickets: 2, isWicket: true, batterName: 'Rohan Verma' });

    // Unique non-null seqs in strictly ascending order
    const realSeqs = inn.points.slice(1).map((p) => p.seq);
    expect(realSeqs).toEqual([101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111]);
    expect(new Set(realSeqs).size).toBe(11);
  });

  it('handles empty innings, zero-run completed all-out innings, early chase, both innings ordering, and omits unstarted innings 2', () => {
    // Empty valid innings 1 (unstarted innings 2 omitted)
    const empty = buildWormChartResponse({
      matchId: 'demo',
      cycleNumber: 1,
      maxOvers: 20,
      inningsRows: [makeInnings({ inningsNumber: 1, totalRuns: 0, wickets: 0, legalBalls: 0 })],
      balls: [],
      playerNameById: playerNames,
    });
    expect(empty.asOfSeq).toBe(0);
    expect(empty.innings).toHaveLength(1);
    expect(empty.innings[0].points).toHaveLength(1);
    expect(empty.innings[0].points[0].seq).toBeNull();

    // Both innings: 0/10 all-out in 1.4 overs + early chase 4/0 in 0.1 overs
    const both = buildWormChartResponse({
      matchId: 'demo',
      cycleNumber: 2,
      maxOvers: 20,
      inningsRows: [
        makeInnings({ inningsNumber: 2, battingTeamId: 'tb', battingTeamShortName: 'AUS', status: InningsStatus.COMPLETED, targetRuns: 1, totalRuns: 4, wickets: 0, legalBalls: 1 }),
        makeInnings({ inningsNumber: 1, battingTeamId: 'ta', battingTeamShortName: 'IND', status: InningsStatus.COMPLETED, targetRuns: null, totalRuns: 0, wickets: 10, legalBalls: 10 }),
      ],
      balls: [
        ...Array.from({ length: 10 }, (_, i) =>
          makeBall({ seq: 200 + i, inningsNumber: 1, outcome: DeliveryOutcome.WICKET, isWicket: true, scoreAfter: 0, wicketsAfter: i + 1, legalBallsAfter: i + 1 }),
        ),
        makeBall({ seq: 210, inningsNumber: 2, batterId: 'b2', bowlerId: 'bw2', outcome: DeliveryOutcome.FOUR, scoreAfter: 4, wicketsAfter: 0, legalBallsAfter: 1 }),
      ],
      playerNameById: playerNames,
    });

    expect(both.asOfSeq).toBe(210);
    expect(both.innings.map((i) => i.inningsNumber)).toEqual([1, 2]);
    // Completed innings 1 with 0 runs is clearly distinguishable from unstarted innings
    expect(both.innings[0]).toMatchObject({ status: InningsStatus.COMPLETED, score: 0, wickets: 10, legalBalls: 10, overs: '1.4' });
    expect(both.innings[0].points).toHaveLength(11);
    // Final wicket at (10, 0)
    expect(both.innings[0].points[10]).toMatchObject({ seq: 209, legalBalls: 10, runs: 0, wickets: 10, isWicket: true });
    // Early chase ends cleanly at (1, 4) — not padded to 120 balls
    expect(both.innings[1]).toMatchObject({ status: InningsStatus.COMPLETED, targetRuns: 1, score: 4, wickets: 0, legalBalls: 1, overs: '0.1' });
    expect(both.innings[1].points).toHaveLength(2);
    expect(both.innings[1].points[1]).toMatchObject({ seq: 210, legalBalls: 1, runs: 4, isWicket: false });
  });
});
