import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';
import {
  InningsStatsSnapshot,
  InningsSummary,
  InningsSummarySource,
  InningsSummaryStatus,
} from '../entities/innings-summary.entity';

export class GenerateInningsSummaryDto {
  @ApiProperty({ example: 14, minimum: 1, description: 'Match cycle number of the completed innings' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  cycleNumber!: number;
}

export class InningsSummaryResponseDto {
  @ApiProperty({ example: 'demo' })
  matchId!: string;

  @ApiProperty({ example: 14 })
  cycleNumber!: number;

  @ApiProperty({ example: 1 })
  inningsNumber!: number;

  @ApiProperty({ example: 3180 })
  asOfSeq!: number;

  @ApiProperty({ enum: InningsSummaryStatus })
  status!: InningsSummaryStatus;

  @ApiProperty({ enum: InningsSummarySource })
  source!: InningsSummarySource;

  @ApiProperty()
  summary!: string;

  @ApiProperty({ type: [String], minItems: 3, maxItems: 3 })
  highlights!: [string, string, string];

  @ApiProperty()
  statsSnapshot!: InningsStatsSnapshot;

  @ApiProperty({ nullable: true })
  generatedAt!: string | null;

  @ApiProperty()
  updatedAt!: string;
}

export class InningsSummariesListResponseDto {
  @ApiProperty({ example: 'demo' })
  matchId!: string;

  @ApiProperty({ example: 14 })
  cycleNumber!: number;

  @ApiProperty({ type: [InningsSummaryResponseDto] })
  summaries!: InningsSummaryResponseDto[];
}

export class InningsSummaryGenerateResponseDto {
  @ApiProperty({ example: true })
  accepted!: boolean;

  @ApiProperty({ enum: ['QUEUED', 'ALREADY_GENERATED', 'ALREADY_PROCESSING'] })
  outcome!: 'QUEUED' | 'ALREADY_GENERATED' | 'ALREADY_PROCESSING';

  @ApiProperty({ type: InningsSummaryResponseDto })
  summary!: InningsSummaryResponseDto;
}

export function toInningsSummaryDto(entity: InningsSummary): InningsSummaryResponseDto {
  return {
    matchId: entity.matchId,
    cycleNumber: Number(entity.cycleNumber),
    inningsNumber: Number(entity.inningsNumber),
    asOfSeq: Number(entity.asOfSeq),
    status: entity.status,
    source: entity.source,
    summary: entity.summary,
    highlights: [entity.highlights[0], entity.highlights[1], entity.highlights[2]],
    statsSnapshot: entity.statsSnapshot,
    generatedAt: entity.generatedAt ? entity.generatedAt.toISOString() : null,
    updatedAt: entity.updatedAt.toISOString(),
  };
}
