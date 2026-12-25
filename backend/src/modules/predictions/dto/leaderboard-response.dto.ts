import { ApiProperty } from '@nestjs/swagger';

export class LeaderboardEntryDto {
  @ApiProperty({ example: 1 })
  rank!: number;

  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty({ example: 'Cricket Fan' })
  name!: string;

  @ApiProperty({ example: 30 })
  points!: number;

  @ApiProperty({ example: 4 })
  totalPredictions!: number;

  @ApiProperty({ example: 3 })
  correctPredictions!: number;

  @ApiProperty({ example: 0 })
  adjacentPredictions!: number;

  @ApiProperty({ example: 1 })
  incorrectPredictions!: number;
}

export class LeaderboardResponseDto {
  @ApiProperty({ example: 'demo' })
  matchId!: string;

  @ApiProperty({ example: 1 })
  cycleNumber!: number;

  @ApiProperty({ type: [LeaderboardEntryDto] })
  leaderboard!: LeaderboardEntryDto[];
}
