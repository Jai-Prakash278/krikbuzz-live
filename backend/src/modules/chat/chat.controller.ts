import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { SafeUserDto } from '../users/dto/safe-user.dto';
import { ChatRateLimitException, ChatService } from './chat.service';
import {
  ChatHistoryResponseDto,
  ChatMessageResponseDto,
} from './dto/chat-response.dto';
import { CreateChatMessageDto } from './dto/create-chat-message.dto';
import { parseChatLimit } from './utils/chat-cursor';

@ApiTags('Chat')
@Controller('matches/:id/chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Post a moderated fan chat message (5 attempts / 10s / user)',
  })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiCreatedResponse({ type: ChatMessageResponseDto })
  @ApiUnauthorizedResponse({ description: 'Missing, invalid, or expired Bearer token' })
  @ApiNotFoundResponse({ description: 'Match not found' })
  @ApiUnprocessableEntityResponse({ description: 'Message rejected by moderation' })
  @ApiTooManyRequestsResponse({ description: 'User chat rate limit exceeded (max 5 per 10s)' })
  @ApiServiceUnavailableResponse({ description: 'Chat moderation temporarily unavailable' })
  async postMessage(
    @Param('id') matchId: string,
    @CurrentUser() user: SafeUserDto | undefined,
    @Body() dto: CreateChatMessageDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ChatMessageResponseDto> {
    if (!user) {
      throw new UnauthorizedException('Authentication required');
    }

    try {
      return await this.chatService.submitMessage(matchId, user, dto);
    } catch (error: unknown) {
      if (error instanceof ChatRateLimitException) {
        res.setHeader('Retry-After', String(error.retryAfterSeconds));
      }
      throw error;
    }
  }

  @Get()
  @ApiOperation({
    summary: 'Fetch recent approved chat messages with cursor pagination (supporting endpoint)',
  })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiQuery({ name: 'limit', required: false, example: 50, description: '1..100, default 50' })
  @ApiQuery({ name: 'cursor', required: false, description: 'Opaque cursor from previous nextCursor' })
  @ApiOkResponse({ type: ChatHistoryResponseDto })
  @ApiNotFoundResponse({ description: 'Match not found' })
  async getHistory(
    @Param('id') matchId: string,
    @Query('limit') rawLimit?: string,
    @Query('cursor') rawCursor?: string,
  ): Promise<ChatHistoryResponseDto> {
    const limit = parseChatLimit(rawLimit);
    return this.chatService.getChatHistory(matchId, limit, rawCursor);
  }
}
