import { ApiProperty } from '@nestjs/swagger';
import { User } from '../entities/user.entity';
import { UserRole } from '../enums/user-role.enum';

export class SafeUserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Cricket Fan' })
  name!: string;

  @ApiProperty({ example: 'fan@example.com' })
  email!: string;

  @ApiProperty({ enum: UserRole, example: UserRole.FAN })
  role!: UserRole;
}

export function toSafeUser(user: Pick<User, 'id' | 'name' | 'email' | 'role'>): SafeUserDto {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  };
}
