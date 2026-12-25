import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class AskMatchRequestDto {
  @ApiProperty({
    example: 'What is the current score and run rate?',
    maxLength: 500,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'Question cannot be empty' })
  @MaxLength(500, { message: 'Question cannot exceed 500 characters' })
  question!: string;
}

export type AskMatchSource = 'AI' | 'DATABASE';

export class AskMatchResponseDto {
  @ApiProperty({
    example: 'IND are 42/1 after 4.3 overs (current run rate 9.33).',
  })
  answer!: string;

  @ApiProperty({ example: 'demo' })
  matchId!: string;

  @ApiProperty({ example: 1 })
  cycleNumber!: number;

  @ApiProperty({ example: 27 })
  asOfSeq!: number;

  @ApiProperty({ enum: ['AI', 'DATABASE'], example: 'AI' })
  source!: AskMatchSource;

  @ApiProperty({ example: true })
  supported!: boolean;
}
