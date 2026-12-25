import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { LeaderboardResponseDto } from './dto/leaderboard-response.dto';
import { LeaderboardService } from './leaderboard.service';
import { ParseOptionalCyclePipe } from './pipes/parse-optional-cycle.pipe';

@ApiTags('Predictions')
@Controller('matches/:id/leaderboard')
export class LeaderboardController {
  constructor(private readonly leaderboardService: LeaderboardService) {}

  @Get()
  @ApiOperation({ summary: 'Get match prediction leaderboard (current cycle by default)' })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiQuery({ name: 'cycleNumber', required: false, example: 1 })
  @ApiOkResponse({ type: LeaderboardResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid cycleNumber query parameter' })
  @ApiNotFoundResponse({ description: 'Match not found' })
  async getLeaderboard(
    @Param('id') matchId: string,
    @Query('cycleNumber') rawCycle?: string,
  ): Promise<LeaderboardResponseDto> {
    const cycleNumber = new ParseOptionalCyclePipe().transform(rawCycle);
    return this.leaderboardService.getLeaderboard(matchId, cycleNumber);
  }
}
