import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import {
  MAX_EMAIL_LENGTH,
  MAX_NAME_LENGTH,
  MAX_PASSWORD_BYTES,
  MIN_PASSWORD_LENGTH,
} from '../constants/auth.constants';
import { MaxUtf8Bytes } from '../validators/max-utf8-bytes.validator';

export class SignupDto {
  @ApiProperty({ example: 'Cricket Fan', maxLength: MAX_NAME_LENGTH })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'name must not be empty' })
  @MaxLength(MAX_NAME_LENGTH)
  name!: string;

  @ApiProperty({ example: 'fan@example.com', maxLength: MAX_EMAIL_LENGTH })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString()
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(MAX_EMAIL_LENGTH)
  email!: string;

  @ApiProperty({
    example: 'StrongPassword123!',
    minLength: MIN_PASSWORD_LENGTH,
    description: `Minimum ${MIN_PASSWORD_LENGTH} characters, maximum ${MAX_PASSWORD_BYTES} UTF-8 bytes`,
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(MIN_PASSWORD_LENGTH, {
    message: `password must be at least ${MIN_PASSWORD_LENGTH} characters`,
  })
  @MaxUtf8Bytes(MAX_PASSWORD_BYTES, {
    message: `password must not exceed ${MAX_PASSWORD_BYTES} bytes`,
  })
  password!: string;
}
