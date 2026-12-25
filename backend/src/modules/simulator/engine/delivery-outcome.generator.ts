import { DeliveryOutcome } from '../../matches/enums/match.enums';

export interface OutcomeWeight {
  outcome: DeliveryOutcome;
  weight: number;
}

export const DEFAULT_OUTCOME_WEIGHTS: readonly OutcomeWeight[] = [
  { outcome: DeliveryOutcome.DOT, weight: 30 },
  { outcome: DeliveryOutcome.SINGLE, weight: 30 },
  { outcome: DeliveryOutcome.DOUBLE, weight: 10 },
  { outcome: DeliveryOutcome.TRIPLE, weight: 2 },
  { outcome: DeliveryOutcome.FOUR, weight: 12 },
  { outcome: DeliveryOutcome.SIX, weight: 6 },
  { outcome: DeliveryOutcome.WICKET, weight: 5 },
  { outcome: DeliveryOutcome.WIDE, weight: 3 },
  { outcome: DeliveryOutcome.NO_BALL, weight: 2 },
];

export type RandomFn = () => number;

export class DeliveryOutcomeGenerator {
  private readonly totalWeight: number;

  constructor(
    private readonly weights: readonly OutcomeWeight[] = DEFAULT_OUTCOME_WEIGHTS,
    private readonly randomFn: RandomFn = Math.random,
  ) {
    this.totalWeight = this.weights.reduce((sum, entry) => sum + entry.weight, 0);
    if (this.totalWeight !== 100) {
      throw new Error(`Outcome weights must sum to 100, got ${this.totalWeight}`);
    }
  }

  generate(isFreeHit: boolean = false): DeliveryOutcome {
    const raw = this.randomFn();
    const clamped = Math.min(Math.max(raw, 0), 0.999999999);
    let cursor = clamped * this.totalWeight;

    for (const entry of this.weights) {
      cursor -= entry.weight;
      if (cursor < 0) {
        // Ordinary simulated wickets cannot occur on a free hit
        if (isFreeHit && entry.outcome === DeliveryOutcome.WICKET) {
          return DeliveryOutcome.DOT;
        }
        return entry.outcome;
      }
    }

    return DeliveryOutcome.DOT;
  }
}
