import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ChatMessage } from '../entities/chat-message.entity';

export class ChatUserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Cricket Fan' })
  name!: string;
}

export class ChatMessageResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'demo' })
  matchId!: string;

  @ApiProperty({ example: 1 })
  cycleNumber!: number;

  @ApiProperty({ type: ChatUserDto })
  user!: ChatUserDto;

  @ApiProperty({ example: 'What a brilliant six!' })
  text!: string;

  @ApiProperty({ example: '2026-12-25T12:00:00.000Z' })
  createdAt!: string;
}

export class ChatHistoryResponseDto {
  @ApiProperty({ example: 'demo' })
  matchId!: string;

  @ApiProperty({ type: [ChatMessageResponseDto] })
  messages!: ChatMessageResponseDto[];

  @ApiPropertyOptional({ nullable: true, example: null })
  nextCursor!: string | null;
}

export function toChatMessageResponseDto(
  message: ChatMessage,
  userName?: string,
): ChatMessageResponseDto {
  return {
    id: message.id,
    matchId: message.matchId,
    cycleNumber: Number(message.cycleNumber),
    user: {
      id: message.userId,
      name: userName ?? message.user?.name ?? '',
    },
    text: message.text,
    createdAt: message.createdAt.toISOString(),
  };
}
