import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ModerationService } from '../ai/moderation.service';
import { Match } from '../matches/entities/match.entity';
import { RealtimeGatewayService } from '../realtime/services/realtime-gateway.service';
import { SafeUserDto } from '../users/dto/safe-user.dto';
import { ChatRateLimitService } from './chat-rate-limit.service';
import {
  ChatHistoryResponseDto,
  ChatMessageResponseDto,
  toChatMessageResponseDto,
} from './dto/chat-response.dto';
import { CreateChatMessageDto } from './dto/create-chat-message.dto';
import { ChatMessage, ChatModerationStatus } from './entities/chat-message.entity';
import { decodeChatCursor, encodeChatCursor } from './utils/chat-cursor';

export class ChatRateLimitException extends HttpException {
  constructor(public readonly retryAfterSeconds: number) {
    super(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        error: 'Too Many Requests',
        message: 'Rate limit exceeded: maximum 5 chat messages per 10 seconds',
        retryAfterSeconds,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Match)
    private readonly matchRepository: Repository<Match>,
    @InjectRepository(ChatMessage)
    private readonly chatRepository: Repository<ChatMessage>,
    private readonly rateLimitService: ChatRateLimitService,
    private readonly moderationService: ModerationService,
    private readonly realtimeGateway: RealtimeGatewayService,
  ) {}

  async submitMessage(
    matchId: string,
    user: SafeUserDto,
    dto: CreateChatMessageDto,
  ): Promise<ChatMessageResponseDto> {
    // 1. Verify match exists before consuming quota or calling AI
    const matchExists = await this.matchRepository.exists({ where: { id: matchId } });
    if (!matchExists) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    // 2. Enforce rolling 5 messages / 10s limit per authenticated user (across all matches)
    // BEFORE calling Gemini to protect free-tier quota
    const rateDecision = this.rateLimitService.consume(user.id);
    if (!rateDecision.allowed) {
      throw new ChatRateLimitException(rateDecision.retryAfterSeconds);
    }

    // 3. Call Gemini moderation OUTSIDE any DB transaction or match-row lock
    let moderationResult;
    try {
      moderationResult = await this.moderationService.moderateMessage(dto.text);
    } catch (error: unknown) {
      this.logger.warn(
        `Chat moderation unavailable for match=${matchId}: ${
          error instanceof Error ? error.name : 'unknown error'
        }`,
      );
      throw new ServiceUnavailableException(
        'Chat moderation is temporarily unavailable. Please try again later.',
      );
    }

    // 4. Reject abusive content with HTTP 422 (never persisted, never broadcast)
    if (!moderationResult.allowed) {
      throw new UnprocessableEntityException(
        'Your message violates community guidelines and was not posted.',
      );
    }

    // 5. Persist approved message inside a short transaction using current authoritative cycle
    const responseDto = await this.dataSource.transaction(async (manager) => {
      const currentMatch = await manager.getRepository(Match).findOne({
        where: { id: matchId },
        select: { id: true, currentCycle: true },
      });
      if (!currentMatch) {
        throw new NotFoundException(`Match '${matchId}' not found`);
      }

      const chatRepo = manager.getRepository(ChatMessage);
      const saved = await chatRepo.save(
        chatRepo.create({
          matchId: currentMatch.id,
          userId: user.id,
          cycleNumber: Number(currentMatch.currentCycle),
          text: dto.text,
          moderationStatus: ChatModerationStatus.APPROVED,
          moderationProvider: moderationResult.provider,
        }),
      );

      return toChatMessageResponseDto(saved, user.name);
    });

    // 6. Broadcast strictly AFTER database commit succeeds
    this.realtimeGateway.broadcastMatchEvent({
      type: 'chat',
      matchId: responseDto.matchId,
      message: responseDto,
    });

    return responseDto;
  }

  async getChatHistory(
    matchId: string,
    limit: number,
    rawCursor?: string,
  ): Promise<ChatHistoryResponseDto> {
    const matchExists = await this.matchRepository.exists({ where: { id: matchId } });
    if (!matchExists) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const qb = this.chatRepository
      .createQueryBuilder('msg')
      .innerJoinAndSelect('msg.user', 'u')
      .where('msg.match_id = :matchId', { matchId })
      .andWhere('msg.moderation_status = :approved', {
        approved: ChatModerationStatus.APPROVED,
      });

    if (rawCursor !== undefined && rawCursor.trim() !== '') {
      const cursor = decodeChatCursor(rawCursor.trim());
      qb.andWhere(
        '(msg.created_at < :cursorCreatedAt OR (msg.created_at = :cursorCreatedAt AND msg.id < :cursorId))',
        {
          cursorCreatedAt: cursor.createdAt.toISOString(),
          cursorId: cursor.id,
        },
      );
    }

    // Fetch limit + 1 to detect whether older pages exist without a COUNT query
    const rows = await qb
      .orderBy('msg.createdAt', 'DESC')
      .addOrderBy('msg.id', 'DESC')
      .take(limit + 1)
      .getMany();

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor =
      hasMore && page.length > 0
        ? encodeChatCursor(page[page.length - 1].createdAt, page[page.length - 1].id)
        : null;

    return {
      matchId,
      messages: page.map((row) => toChatMessageResponseDto(row)),
      nextCursor,
    };
  }
}
