import { DeliveryOutcome } from '../matches/enums/match.enums';

export interface DeterministicCommentaryInput {
  outcome: DeliveryOutcome;
  batterName?: string;
  bowlerName?: string;
  batterRuns: number;
  extraRuns: number;
  totalRuns: number;
  isWicket: boolean;
  scoreAfter: number;
  wicketsAfter: number;
}

/**
 * Pure, fast, deterministic template commentary using ONLY persisted delivery facts.
 * Never invents shot directions, techniques, fielding positions, or dismissal methods.
 */
export function buildDeterministicCommentary(input: DeterministicCommentaryInput): string {
  const batter = input.batterName?.trim() || 'The batter';
  const bowler = input.bowlerName?.trim() || 'the bowler';
  const score = `${input.scoreAfter}/${input.wicketsAfter}`;

  switch (input.outcome) {
    case DeliveryOutcome.DOT:
      return `No runs scored off ${bowler}. Score is ${score}.`;
    case DeliveryOutcome.SINGLE:
      return `${batter} scores 1 run off ${bowler}. Score moves to ${score}.`;
    case DeliveryOutcome.DOUBLE:
      return `${batter} adds 2 runs off ${bowler}. Score moves to ${score}.`;
    case DeliveryOutcome.TRIPLE:
      return `${batter} takes 3 runs off ${bowler}. Score moves to ${score}.`;
    case DeliveryOutcome.FOUR:
      return `${batter} scores four runs off ${bowler}. Score moves to ${score}.`;
    case DeliveryOutcome.SIX:
      return `${batter} hits six runs off ${bowler}. Score moves to ${score}.`;
    case DeliveryOutcome.WICKET:
      return `A wicket falls off ${bowler}. The batting side is now ${score}.`;
    case DeliveryOutcome.WIDE:
      return `Wide ball from ${bowler} adds ${input.extraRuns} extra run. Score is ${score}.`;
    case DeliveryOutcome.NO_BALL:
      return `No-ball from ${bowler} adds ${input.extraRuns} extra run. Free hit next. Score is ${score}.`;
    default:
      return `Delivery adds ${input.totalRuns} run(s). Score is ${score}.`;
  }
}
