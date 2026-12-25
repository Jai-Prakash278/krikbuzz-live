import { PredictionBucket } from '../enums/prediction.enums';

const BUCKET_INDEX: Record<PredictionBucket, number> = {
  [PredictionBucket.ZERO_TO_FIVE]: 0,
  [PredictionBucket.SIX_TO_TEN]: 1,
  [PredictionBucket.ELEVEN_PLUS]: 2,
};

export function runsToBucket(actualRuns: number): PredictionBucket {
  if (!Number.isInteger(actualRuns) || actualRuns < 0) {
    throw new Error(`Invalid actualRuns value for bucket calculation: ${actualRuns}`);
  }
  if (actualRuns <= 5) {
    return PredictionBucket.ZERO_TO_FIVE;
  }
  if (actualRuns <= 10) {
    return PredictionBucket.SIX_TO_TEN;
  }
  return PredictionBucket.ELEVEN_PLUS;
}

export function calculatePredictionPoints(
  predicted: PredictionBucket,
  actual: PredictionBucket,
): 0 | 3 | 10 {
  const distance = Math.abs(BUCKET_INDEX[predicted] - BUCKET_INDEX[actual]);
  if (distance === 0) {
    return 10;
  }
  if (distance === 1) {
    return 3;
  }
  return 0;
}
