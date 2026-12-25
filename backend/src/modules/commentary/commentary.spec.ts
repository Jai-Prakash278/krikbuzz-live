import { DeliveryOutcome } from '../matches/enums/match.enums';
import {
  CommentaryDeliveryFact,
  validateCommentaryBatchResponse,
} from './commentary-validator';
import { buildDeterministicCommentary } from './deterministic-commentary';

const sampleFacts: CommentaryDeliveryFact[] = [
  {
    seq: 1,
    cycleNumber: 1,
    inningsNumber: 1,
    outcome: DeliveryOutcome.FOUR,
    batterName: 'Aarav Sharma',
    bowlerName: 'Mitchell Hale',
    batterRuns: 4,
    extraRuns: 0,
    totalRuns: 4,
    isWicket: false,
    scoreAfter: 4,
    wicketsAfter: 0,
  },
  {
    seq: 2,
    cycleNumber: 1,
    inningsNumber: 1,
    outcome: DeliveryOutcome.WICKET,
    batterName: 'Aarav Sharma',
    bowlerName: 'Mitchell Hale',
    batterRuns: 0,
    extraRuns: 0,
    totalRuns: 0,
    isWicket: true,
    scoreAfter: 4,
    wicketsAfter: 1,
  },
];

describe('Commentary helpers (unit)', () => {
  it('generates accurate deterministic commentary for every delivery outcome', () => {
    const outcomes: DeliveryOutcome[] = [
      DeliveryOutcome.DOT,
      DeliveryOutcome.SINGLE,
      DeliveryOutcome.DOUBLE,
      DeliveryOutcome.TRIPLE,
      DeliveryOutcome.FOUR,
      DeliveryOutcome.SIX,
      DeliveryOutcome.WICKET,
      DeliveryOutcome.WIDE,
      DeliveryOutcome.NO_BALL,
    ];

    for (const outcome of outcomes) {
      const text = buildDeterministicCommentary({
        outcome,
        batterName: 'Aarav Sharma',
        bowlerName: 'Mitchell Hale',
        batterRuns: outcome === DeliveryOutcome.FOUR ? 4 : outcome === DeliveryOutcome.SIX ? 6 : 0,
        extraRuns:
          outcome === DeliveryOutcome.WIDE || outcome === DeliveryOutcome.NO_BALL ? 1 : 0,
        totalRuns: 1,
        isWicket: outcome === DeliveryOutcome.WICKET,
        scoreAfter: 12,
        wicketsAfter: 2,
      });
      expect(text.length).toBeGreaterThan(10);
      expect(text).toContain('12/2');
    }
  });

  it('accepts valid grounded batch commentary', () => {
    const raw = JSON.stringify({
      commentaries: [
        { seq: 1, text: 'Aarav Sharma adds four runs off Mitchell Hale. Score is 4/0.' },
        { seq: 2, text: 'Wicket! Mitchell Hale strikes and the score is 4/1.' },
      ],
    });
    const res = validateCommentaryBatchResponse(raw, sampleFacts);
    expect(res.validBySeq.size).toBe(2);
    expect(res.rejectedSeqs).toEqual([]);
  });

  it('rejects malformed JSON, conflicting scores, HTML tags, duplicates, missing seqs, and false wicket claims', () => {
    const badJson = validateCommentaryBatchResponse('not-json', sampleFacts);
    expect(badJson.validBySeq.size).toBe(0);
    expect(badJson.rejectedSeqs).toEqual([1, 2]);

    const conflicting = validateCommentaryBatchResponse(
      JSON.stringify({
        commentaries: [
          { seq: 1, text: 'Four runs! Score is 99/3.' },
          { seq: 2, text: 'Quiet dot ball, no damage done.' },
        ],
      }),
      sampleFacts,
    );
    expect(conflicting.validBySeq.size).toBe(0);
    expect(conflicting.rejectedSeqs).toEqual([1, 2]);

    const xssAndFalseWicket = validateCommentaryBatchResponse(
      JSON.stringify({
        commentaries: [
          { seq: 1, text: 'Wicket falls off Mitchell Hale <script>alert(1)</script>.' },
          { seq: 1, text: 'Duplicate entry should be ignored.' },
          { seq: 999, text: 'Unknown seq should be ignored.' },
        ],
      }),
      sampleFacts,
    );
    expect(xssAndFalseWicket.validBySeq.size).toBe(0);
    expect(xssAndFalseWicket.rejectedSeqs).toEqual([1, 2]);
  });

  it('rejects invented shot/dismissal details and contradictory delivery outcomes', () => {
    const inventedDetailAndWrongOutcome = validateCommentaryBatchResponse(
      JSON.stringify({
        commentaries: [
          { seq: 1, text: 'Aarav Sharma hits a cover drive for four off Mitchell Hale. Score 4/0.' },
          { seq: 2, text: 'Out lbw off Mitchell Hale! Score 4/1.' },
        ],
      }),
      sampleFacts,
    );
    expect(inventedDetailAndWrongOutcome.validBySeq.size).toBe(0);
    expect(inventedDetailAndWrongOutcome.rejectedSeqs).toEqual([1, 2]);

    const wrongOutcomeOnDot = validateCommentaryBatchResponse(
      JSON.stringify({
        commentaries: [
          { seq: 1, text: 'A wide delivery from Mitchell Hale! Score 4/0.' },
        ],
      }),
      [sampleFacts[0]],
    );
    expect(wrongOutcomeOnDot.validBySeq.size).toBe(0);
    expect(wrongOutcomeOnDot.rejectedSeqs).toEqual([1]);
  });
});
