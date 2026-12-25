import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { MAX_EMAIL_LENGTH, MAX_PASSWORD_BYTES } from '../constants/auth.constants';
import { MaxUtf8Bytes } from '../validators/max-utf8-bytes.validator';

export class LoginDto {
  @ApiProperty({ example: 'fan@example.com', maxLength: MAX_EMAIL_LENGTH })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString()
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(MAX_EMAIL_LENGTH)
  email!: string;

  @ApiProperty({ example: 'StrongPassword123!' })
  @IsString()
  @IsNotEmpty()
  @MaxUtf8Bytes(MAX_PASSWORD_BYTES, {
    message: `password must not exceed ${MAX_PASSWORD_BYTES} bytes`,
  })
  password!: string;
}
