import { BadRequestException, Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { BallsListResponseDto } from './dto/ball-response.dto';
import { MatchesListResponseDto, MatchSummaryDto } from './dto/match-response.dto';
import { MatchesService } from './matches.service';
import { ParseSinceSeqPipe } from './pipes/parse-since-seq.pipe';

@ApiTags('Matches')
@Controller('matches')
export class MatchesController {
  constructor(private readonly matchesService: MatchesService) {}

  @Get()
  @ApiOperation({ summary: 'List available cricket matches with current scores' })
  @ApiOkResponse({ type: MatchesListResponseDto })
  async listMatches(): Promise<MatchesListResponseDto> {
    return this.matchesService.listMatches();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single match summary by public ID (supporting endpoint)' })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiOkResponse({ type: MatchSummaryDto })
  @ApiNotFoundResponse({ description: 'Match not found' })
  async getMatchById(@Param('id') id: string): Promise<MatchSummaryDto> {
    return this.matchesService.getMatchById(id);
  }

  @Get(':id/balls')
  @ApiOperation({
    summary: 'Fetch persisted ball-by-ball history after a given sequence number',
  })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiQuery({
    name: 'since',
    required: false,
    description: 'Return all deliveries with seq > since (defaults to 0)',
    example: 0,
  })
  @ApiQuery({
    name: 'cycleNumber',
    required: false,
    description: 'Optional filter for efficient current-cycle initialization (supporting param)',
    example: 1,
  })
  @ApiOkResponse({ type: BallsListResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid since or cycleNumber query parameter' })
  @ApiNotFoundResponse({ description: 'Match not found' })
  async getBalls(
    @Param('id') id: string,
    @Query('since') rawSince?: string,
    @Query('cycleNumber') rawCycle?: string,
  ): Promise<BallsListResponseDto> {
    const since = new ParseSinceSeqPipe().transform(rawSince);
    let cycleNumber: number | undefined;
    if (rawCycle !== undefined) {
      if (!/^[1-9]\d*$/.test(rawCycle) || !Number.isSafeInteger(Number(rawCycle))) {
        throw new BadRequestException('cycleNumber must be a positive integer');
      }
      cycleNumber = Number(rawCycle);
    }
    return this.matchesService.getBallsSince(id, since, cycleNumber);
  }
}
