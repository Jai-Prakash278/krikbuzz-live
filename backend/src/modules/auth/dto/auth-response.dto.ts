import { ApiProperty } from '@nestjs/swagger';
import { SafeUserDto } from '../../users/dto/safe-user.dto';

export class AuthResponseDto {
  @ApiProperty({ description: 'JWT Bearer access token' })
  token!: string;

  @ApiProperty({ type: SafeUserDto })
  user!: SafeUserDto;
}
