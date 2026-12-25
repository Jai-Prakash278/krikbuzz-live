import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MatchFormat, MatchStatus } from '../enums/match.enums';

export class TeamDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'India' })
  name!: string;

  @ApiProperty({ example: 'IND' })
  shortName!: string;
}

export class MatchSummaryDto {
  @ApiProperty({ example: 'demo' })
  id!: string;

  @ApiProperty({ type: TeamDto })
  teamA!: TeamDto;

  @ApiProperty({ type: TeamDto })
  teamB!: TeamDto;

  @ApiProperty({ enum: MatchFormat, example: MatchFormat.T20 })
  format!: MatchFormat;

  @ApiProperty({ enum: MatchStatus, example: MatchStatus.LIVE })
  status!: MatchStatus;

  @ApiProperty({ example: 1 })
  currentCycle!: number;

  @ApiProperty({ example: 1 })
  currentInningsNumber!: number;

  @ApiProperty({ example: 20 })
  maxOvers!: number;

  @ApiProperty({ example: 'IND' })
  battingTeamShortName!: string;

  @ApiProperty({ example: 'AUS' })
  bowlingTeamShortName!: string;

  @ApiProperty({ example: 42 })
  score!: number;

  @ApiProperty({ example: 2 })
  wickets!: number;

  @ApiProperty({ example: 4 })
  extras!: number;

  @ApiProperty({ example: 28 })
  legalBalls!: number;

  @ApiProperty({ example: '4.4' })
  overs!: string;

  @ApiProperty({ example: 9.0 })
  currentRunRate!: number;

  @ApiPropertyOptional({ example: 165, nullable: true })
  targetRuns!: number | null;

  @ApiPropertyOptional({ example: 8.2, nullable: true })
  requiredRunRate!: number | null;

  @ApiProperty({ example: 30 })
  latestSeq!: number;

  @ApiPropertyOptional({ example: 'India won by 12 runs', nullable: true })
  resultSummary!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  winnerTeamId!: string | null;
}

export class MatchesListResponseDto {
  @ApiProperty({ type: [MatchSummaryDto] })
  matches!: MatchSummaryDto[];
}
