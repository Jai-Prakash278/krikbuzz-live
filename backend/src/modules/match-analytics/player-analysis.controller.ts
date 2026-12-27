import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ParseOptionalCyclePipe } from '../predictions/pipes/parse-optional-cycle.pipe';
import { SafeUserDto } from '../users/dto/safe-user.dto';
import {
  AnalyzePlayerDto,
  MatchPlayersResponseDto,
  PlayerAnalysisResponseDto,
  PlayerStatsResponseDto,
} from './dto/player-analysis.dto';
import { PlayerAnalysisRateLimitService } from './player-analysis-rate-limit.service';
import {
  parseInningsScope,
  PlayerAnalysisService,
} from './player-analysis.service';

@ApiTags('Match Analytics')
@Controller('matches/:id/players')
export class PlayerAnalysisController {
  constructor(
    private readonly playerAnalysisService: PlayerAnalysisService,
    private readonly rateLimitService: PlayerAnalysisRateLimitService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List both squads for a match (including players who have not yet batted or bowled)',
  })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiResponse({ status: 200, type: MatchPlayersResponseDto })
  @ApiResponse({ status: 404, description: 'Match not found' })
  async getMatchPlayers(
    @Param('id') matchId: string,
  ): Promise<MatchPlayersResponseDto> {
    return this.playerAnalysisService.getMatchPlayers(matchId);
  }

  @Get(':playerId/stats')
  @ApiOperation({
    summary: 'Get immutable snapshot-consistent batting and bowling statistics for a player',
  })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiParam({ name: 'playerId', format: 'uuid' })
  @ApiQuery({ name: 'cycleNumber', required: false, example: 1 })
  @ApiQuery({ name: 'innings', required: false, enum: ['1', '2', 'match'] })
  @ApiResponse({ status: 200, type: PlayerStatsResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid playerId, cycleNumber, or innings scope' })
  @ApiResponse({ status: 404, description: 'Match, player, or cycle not found' })
  async getPlayerStats(
    @Param('id') matchId: string,
    @Param('playerId', ParseUUIDPipe) playerId: string,
    @Query('cycleNumber') rawCycle?: string,
    @Query('innings') rawInnings?: string,
  ): Promise<PlayerStatsResponseDto> {
    const cycleNumber = new ParseOptionalCyclePipe().transform(rawCycle);
    const inningsScope = parseInningsScope(rawInnings);
    return this.playerAnalysisService.getPlayerStats(
      matchId,
      playerId,
      cycleNumber,
      inningsScope,
    );
  }

  @Post(':playerId/analysis')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Generate grounded AI performance analysis for a player snapshot (FAN/ADMIN)',
  })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiParam({ name: 'playerId', format: 'uuid' })
  @ApiResponse({ status: 200, type: PlayerAnalysisResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid playerId or request body' })
  @ApiResponse({ status: 401, description: 'Authentication required' })
  @ApiResponse({ status: 404, description: 'Match, player, or cycle not found' })
  @ApiResponse({ status: 429, description: 'Rate limit exceeded (3 requests / 60s / user)' })
  async analyzePlayer(
    @Param('id') matchId: string,
    @Param('playerId', ParseUUIDPipe) playerId: string,
    @Body() dto: AnalyzePlayerDto,
    @CurrentUser() user: SafeUserDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PlayerAnalysisResponseDto> {
    // Enforce per-user rate limit before DB or Gemini work
    const decision = this.rateLimitService.consume(user.id);
    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      if (decision.saturated) {
        throw new HttpException(
          `Player analysis is temporarily at capacity. Please retry in ${decision.retryAfterSeconds}s.`,
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw new HttpException(
        `Player analysis limit reached. Please wait ${decision.retryAfterSeconds}s before trying again.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return this.playerAnalysisService.analyzePlayer(matchId, playerId, dto);
  }
}
