import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { SafeUserDto } from '../users/dto/safe-user.dto';
import { AskMatchRequestDto, AskMatchResponseDto } from './dto/ask-match.dto';
import { MatchQaRateLimitException, MatchQaService } from './match-qa.service';

@ApiTags('Match Q&A')
@Controller('matches/:id/ask')
export class MatchQaController {
  constructor(private readonly matchQaService: MatchQaService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Ask a grounded question about the match (3 requests / 60s / user)',
  })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiOkResponse({ type: AskMatchResponseDto })
  @ApiUnauthorizedResponse({ description: 'Missing, invalid, or expired Bearer token' })
  @ApiNotFoundResponse({ description: 'Match not found' })
  @ApiTooManyRequestsResponse({ description: 'User Q&A rate limit exceeded (max 3 per 60s)' })
  async ask(
    @Param('id') matchId: string,
    @CurrentUser() user: SafeUserDto | undefined,
    @Body() dto: AskMatchRequestDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AskMatchResponseDto> {
    if (!user) {
      throw new UnauthorizedException('Authentication required');
    }

    try {
      return await this.matchQaService.ask(matchId, user, dto);
    } catch (error: unknown) {
      if (error instanceof MatchQaRateLimitException) {
        res.setHeader('Retry-After', String(error.retryAfterSeconds));
      }
      throw error;
    }
  }
}
