export enum PredictionBucket {
  ZERO_TO_FIVE = '0-5',
  SIX_TO_TEN = '6-10',
  ELEVEN_PLUS = '11+',
}

export enum PredictionStatus {
  PENDING = 'PENDING',
  SETTLED = 'SETTLED',
  CANCELLED = 'CANCELLED',
}

export const ALLOWED_PREDICTION_BUCKETS: readonly PredictionBucket[] = [
  PredictionBucket.ZERO_TO_FIVE,
  PredictionBucket.SIX_TO_TEN,
  PredictionBucket.ELEVEN_PLUS,
];
