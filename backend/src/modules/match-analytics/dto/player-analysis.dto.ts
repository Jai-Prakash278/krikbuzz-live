import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';
import {
  InningsScope,
  PlayerAnalysisContent,
  PlayerAnalysisSource,
  PlayerBattingStats,
  PlayerBowlingStats,
} from '../player-analysis.types';

export class AnalyzePlayerDto {
  @ApiPropertyOptional({
    example: 14,
    minimum: 1,
    description: 'Match cycle number (defaults to current cycle when omitted)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  cycleNumber?: number;

  @ApiPropertyOptional({
    enum: ['1', '2', 'match'],
    default: 'match',
    description: 'Innings scope to analyze',
  })
  @IsOptional()
  @IsIn(['1', '2', 'match'])
  inningsScope?: InningsScope;
}

export class MatchSquadPlayerDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  role!: string;

  @ApiProperty()
  battingOrder!: number;
}

export class MatchSquadTeamDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  shortName!: string;

  @ApiProperty({ type: [MatchSquadPlayerDto] })
  players!: MatchSquadPlayerDto[];
}

export class MatchPlayersResponseDto {
  @ApiProperty({ example: 'demo' })
  matchId!: string;

  @ApiProperty({ type: [MatchSquadTeamDto] })
  teams!: MatchSquadTeamDto[];
}

export class PlayerIdentityDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  teamShortName!: string;

  @ApiProperty()
  role!: string;
}

export class PlayerStatsResponseDto {
  @ApiProperty({ example: 'demo' })
  matchId!: string;

  @ApiProperty({ example: 14 })
  cycleNumber!: number;

  @ApiProperty({ enum: ['1', '2', 'match'], example: 'match' })
  inningsScope!: InningsScope;

  @ApiProperty({ example: 3180 })
  asOfSeq!: number;

  @ApiProperty({ type: PlayerIdentityDto })
  player!: PlayerIdentityDto;

  @ApiProperty()
  batting!: PlayerBattingStats;

  @ApiProperty()
  bowling!: PlayerBowlingStats;

  @ApiProperty()
  insufficientData!: boolean;

  @ApiProperty()
  limitedSample!: boolean;
}

export class PlayerAnalysisContentDto implements PlayerAnalysisContent {
  @ApiProperty()
  overview!: string;

  @ApiProperty()
  strengths!: string;

  @ApiProperty()
  impact!: string;

  @ApiProperty()
  areasForImprovement!: string;
}

export class PlayerAnalysisResponseDto {
  @ApiProperty({ example: 'demo' })
  matchId!: string;

  @ApiProperty({ example: 14 })
  cycleNumber!: number;

  @ApiProperty({ enum: ['1', '2', 'match'], example: 'match' })
  inningsScope!: InningsScope;

  @ApiProperty({ example: 3180 })
  asOfSeq!: number;

  @ApiProperty({ enum: ['AI', 'DATABASE'] })
  source!: PlayerAnalysisSource;

  @ApiProperty({ type: PlayerStatsResponseDto })
  stats!: PlayerStatsResponseDto;

  @ApiProperty({ type: PlayerAnalysisContentDto })
  analysis!: PlayerAnalysisContentDto;
}
