import { ApiProperty } from '@nestjs/swagger';
import { DeliveryOutcome, InningsStatus } from '../../matches/enums/match.enums';

export class WormPointDto {
  @ApiProperty({ nullable: true, example: 3061, description: 'Unique persisted ball sequence (null for synthetic origin point)' })
  seq!: number | null;

  @ApiProperty({ example: 1, description: 'Horizontal coordinate: legal deliveries completed (legalBallsAfter)' })
  legalBalls!: number;

  @ApiProperty({ example: '0.1' })
  overs!: string;

  @ApiProperty({ example: 4, description: 'Vertical coordinate: cumulative innings score (scoreAfter)' })
  runs!: number;

  @ApiProperty({ example: 0, description: 'Cumulative innings wickets (wicketsAfter)' })
  wickets!: number;

  @ApiProperty({ example: false })
  isWicket!: boolean;

  @ApiProperty({ nullable: true, example: true, description: 'null for synthetic origin point' })
  isLegal!: boolean | null;

  @ApiProperty({ enum: DeliveryOutcome, nullable: true, example: DeliveryOutcome.FOUR })
  outcome!: DeliveryOutcome | null;

  @ApiProperty({ nullable: true, example: 'Aarav Sharma' })
  batterName!: string | null;

  @ApiProperty({ nullable: true, example: 'Lachlan Price' })
  bowlerName!: string | null;
}

export class WormInningsDto {
  @ApiProperty({ example: 1 })
  inningsNumber!: number;

  @ApiProperty()
  battingTeamId!: string;

  @ApiProperty({ example: 'IND' })
  battingTeamShortName!: string;

  @ApiProperty({ enum: InningsStatus, example: InningsStatus.COMPLETED })
  status!: InningsStatus;

  @ApiProperty({ nullable: true, example: null })
  targetRuns!: number | null;

  @ApiProperty({ example: 186 })
  score!: number;

  @ApiProperty({ example: 6 })
  wickets!: number;

  @ApiProperty({ example: 120 })
  legalBalls!: number;

  @ApiProperty({ example: '20.0' })
  overs!: string;

  @ApiProperty({ type: [WormPointDto] })
  points!: WormPointDto[];
}

export class WormChartResponseDto {
  @ApiProperty({ example: 'demo' })
  matchId!: string;

  @ApiProperty({ example: 14 })
  cycleNumber!: number;

  @ApiProperty({ example: 20 })
  maxOvers!: number;

  @ApiProperty({ example: 3180, description: 'Highest actual persisted seq in snapshot (0 if cycle has no deliveries yet)' })
  asOfSeq!: number;

  @ApiProperty({ type: [WormInningsDto] })
  innings!: WormInningsDto[];
}
