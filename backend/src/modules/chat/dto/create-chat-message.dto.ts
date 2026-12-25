import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export const MAX_CHAT_MESSAGE_LENGTH = 500;

export class CreateChatMessageDto {
  @ApiProperty({
    example: 'What a brilliant six!',
    maxLength: MAX_CHAT_MESSAGE_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'text must not be empty' })
  @MaxLength(MAX_CHAT_MESSAGE_LENGTH, {
    message: `text must not exceed ${MAX_CHAT_MESSAGE_LENGTH} characters`,
  })
  text!: string;
}
