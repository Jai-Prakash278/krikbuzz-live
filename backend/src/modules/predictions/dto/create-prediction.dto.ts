import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { PredictionBucket } from '../enums/prediction.enums';

export class CreatePredictionDto {
  @ApiProperty({ example: 1, enum: [1, 2], description: 'Innings number (1 or 2)' })
  @IsInt()
  @Min(1)
  @Max(2)
  innings!: number;

  @ApiProperty({
    example: 7,
    minimum: 0,
    maximum: 19,
    description: 'Zero-based over number (0 = 1st over, 19 = 20th over)',
  })
  @IsInt()
  @Min(0)
  @Max(19)
  over!: number;

  @ApiProperty({
    enum: PredictionBucket,
    example: PredictionBucket.SIX_TO_TEN,
    description: 'Predicted total runs bucket for the over',
  })
  @IsEnum(PredictionBucket, {
    message: 'bucket must be one of "0-5", "6-10", or "11+"',
  })
  bucket!: PredictionBucket;

  @ApiPropertyOptional({
    example: 1,
    minimum: 1,
    description:
      'Optional guard against stale submissions across match restarts; defaults to current cycle when omitted',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  cycleNumber?: number;
}
