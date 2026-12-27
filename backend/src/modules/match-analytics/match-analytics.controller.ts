import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Param,
  ParseIntPipe,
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
  GenerateInningsSummaryDto,
  InningsSummariesListResponseDto,
  InningsSummaryGenerateResponseDto,
} from './dto/innings-summary.dto';
import { InningsSummaryRateLimitService } from './innings-summary-rate-limit.service';
import { InningsSummaryService } from './innings-summary.service';

@ApiTags('Match Analytics')
@Controller('matches/:id/innings-summaries')
export class MatchAnalyticsController {
  constructor(
    private readonly summaryService: InningsSummaryService,
    private readonly rateLimitService: InningsSummaryRateLimitService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Get persisted innings summaries for a match cycle (defaults to current cycle)',
  })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiQuery({ name: 'cycleNumber', required: false, example: 1 })
  @ApiResponse({ status: 200, type: InningsSummariesListResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid cycleNumber parameter' })
  @ApiResponse({ status: 404, description: 'Match not found' })
  async getInningsSummaries(
    @Param('id') matchId: string,
    @Query('cycleNumber') rawCycle?: string,
  ): Promise<InningsSummariesListResponseDto> {
    const cycleNumber = new ParseOptionalCyclePipe().transform(rawCycle);
    return this.summaryService.getSummariesForCycle(matchId, cycleNumber);
  }

  @Post(':inningsNumber/generate')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Request an asynchronous AI upgrade for a completed innings summary',
  })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiParam({ name: 'inningsNumber', example: 1 })
  @ApiResponse({ status: 202, type: InningsSummaryGenerateResponseDto })
  @ApiResponse({ status: 200, type: InningsSummaryGenerateResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid inningsNumber or cycleNumber' })
  @ApiResponse({ status: 401, description: 'Authentication required' })
  @ApiResponse({ status: 404, description: 'Match or innings not found' })
  @ApiResponse({ status: 409, description: 'Innings is not yet completed' })
  @ApiResponse({ status: 429, description: 'Rate limit exceeded (3 requests / 60s / user)' })
  async generateInningsSummary(
    @Param('id') matchId: string,
    @Param('inningsNumber', ParseIntPipe) inningsNumber: number,
    @Body() dto: GenerateInningsSummaryDto,
    @CurrentUser() user: SafeUserDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<InningsSummaryGenerateResponseDto> {
    if (inningsNumber !== 1 && inningsNumber !== 2) {
      throw new BadRequestException('inningsNumber must be 1 or 2');
    }

    const decision = this.rateLimitService.consume(user.id);
    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      if (decision.saturated) {
        throw new HttpException(
          `Summary generation is temporarily at capacity. Please retry in ${decision.retryAfterSeconds}s.`,
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw new HttpException(
        `Summary generation limit reached. Please wait ${decision.retryAfterSeconds}s before trying again.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const result = await this.summaryService.requestManualUpgrade(
      matchId,
      dto.cycleNumber,
      inningsNumber,
    );
    res.status(result.httpStatus);
    return result.body;
  }
}
