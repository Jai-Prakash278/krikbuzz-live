import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Prediction } from '../entities/prediction.entity';
import { PredictionBucket, PredictionStatus } from '../enums/prediction.enums';

export class PredictionResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'demo' })
  matchId!: string;

  @ApiProperty({ example: 1 })
  cycleNumber!: number;

  @ApiProperty({ example: 1, description: 'Innings number (1 or 2)' })
  innings!: number;

  @ApiProperty({ example: 7, description: 'Zero-based over number (0 = 1st over)' })
  over!: number;

  @ApiProperty({ enum: PredictionBucket, example: PredictionBucket.SIX_TO_TEN })
  bucket!: PredictionBucket;

  @ApiProperty({ enum: PredictionStatus, example: PredictionStatus.PENDING })
  status!: PredictionStatus;

  @ApiPropertyOptional({ example: 8, nullable: true })
  actualRuns!: number | null;

  @ApiPropertyOptional({ enum: PredictionBucket, example: PredictionBucket.SIX_TO_TEN, nullable: true })
  actualBucket!: PredictionBucket | null;

  @ApiPropertyOptional({ example: 10, nullable: true })
  points!: number | null;

  @ApiPropertyOptional({ example: '2026-12-25T11:30:00.000Z', nullable: true })
  settledAt!: string | null;

  @ApiProperty({ example: '2026-12-25T11:25:00.000Z' })
  createdAt!: string;
}

export class PredictionWindowResponseDto {
  @ApiProperty({ example: 'demo' })
  matchId!: string;

  @ApiProperty({ example: 1 })
  cycleNumber!: number;

  @ApiPropertyOptional({ example: 1, nullable: true })
  innings!: number | null;

  @ApiPropertyOptional({ example: 8, nullable: true, description: 'Zero-based eligible over' })
  over!: number | null;

  @ApiProperty({ example: true })
  isOpen!: boolean;

  @ApiProperty({ enum: PredictionBucket, isArray: true })
  allowedBuckets!: PredictionBucket[];
}

export class MyPredictionsResponseDto {
  @ApiProperty({ example: 'demo' })
  matchId!: string;

  @ApiProperty({ example: 1 })
  cycleNumber!: number;

  @ApiProperty({ type: [PredictionResponseDto] })
  predictions!: PredictionResponseDto[];
}

export function toPredictionResponseDto(prediction: Prediction): PredictionResponseDto {
  return {
    id: prediction.id,
    matchId: prediction.matchId,
    cycleNumber: Number(prediction.cycleNumber),
    innings: Number(prediction.inningsNumber),
    over: Number(prediction.overNumber),
    bucket: prediction.bucket,
    status: prediction.status,
    actualRuns: prediction.actualRuns !== null ? Number(prediction.actualRuns) : null,
    actualBucket: prediction.actualBucket,
    points: prediction.points !== null ? Number(prediction.points) : null,
    settledAt: prediction.settledAt ? prediction.settledAt.toISOString() : null,
    createdAt: prediction.createdAt.toISOString(),
  };
}
