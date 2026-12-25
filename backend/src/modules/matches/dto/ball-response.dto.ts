import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CommentarySource, CommentaryStatus } from '../entities/ball.entity';
import { DeliveryOutcome } from '../enums/match.enums';
import { MatchSummaryDto } from './match-response.dto';

export class BallDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'demo' })
  matchId!: string;

  @ApiProperty({ example: 1 })
  cycleNumber!: number;

  @ApiProperty({ example: 1 })
  inningsNumber!: number;

  @ApiProperty({ example: 1, description: 'Strictly increasing integer sequence number' })
  seq!: number;

  @ApiProperty({ example: 0, description: 'Zero-indexed over number (0 = 1st over)' })
  overNumber!: number;

  @ApiProperty({ example: 1, description: '1-indexed delivery count within the over' })
  deliveryInOver!: number;

  @ApiProperty({ example: '0.1' })
  overs!: string;

  @ApiProperty({ format: 'uuid' })
  batterId!: string;

  @ApiProperty({ example: 'Aarav Sharma' })
  batterName!: string;

  @ApiProperty({ format: 'uuid' })
  bowlerId!: string;

  @ApiProperty({ example: 'Mitchell Hale' })
  bowlerName!: string;

  @ApiProperty({ enum: DeliveryOutcome, example: DeliveryOutcome.FOUR })
  outcome!: DeliveryOutcome;

  @ApiProperty({ example: 4 })
  batterRuns!: number;

  @ApiProperty({ example: 0 })
  extraRuns!: number;

  @ApiProperty({ example: 4 })
  totalRuns!: number;

  @ApiProperty({ example: true })
  isLegal!: boolean;

  @ApiProperty({ example: false })
  isWicket!: boolean;

  @ApiProperty({ example: 4 })
  scoreAfter!: number;

  @ApiProperty({ example: 0 })
  wicketsAfter!: number;

  @ApiProperty({ example: 1 })
  legalBallsAfter!: number;

  @ApiProperty({ example: 'Aarav Sharma scores 4 runs. Score moves to 4/0.' })
  commentary!: string;

  @ApiProperty({ enum: CommentarySource, example: CommentarySource.TEMPLATE })
  commentarySource!: CommentarySource;

  @ApiProperty({ enum: CommentaryStatus, example: CommentaryStatus.PENDING })
  commentaryStatus!: CommentaryStatus;

  @ApiPropertyOptional({ example: 'gemini-3.5-flash-lite', nullable: true })
  commentaryModel?: string | null;

  @ApiPropertyOptional({ example: '2026-12-25T11:20:05.000Z', nullable: true })
  commentaryUpdatedAt?: string | null;

  @ApiProperty({ example: '2026-12-25T11:20:00.000Z' })
  createdAt!: string;
}

export class BallsListResponseDto {
  @ApiProperty({ type: [BallDto] })
  balls!: BallDto[];
}

export class SimulateDeliveryResponseDto {
  @ApiProperty({ type: BallDto })
  ball!: BallDto;

  @ApiProperty({ type: MatchSummaryDto })
  match!: MatchSummaryDto;
}
