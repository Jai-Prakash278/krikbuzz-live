import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { AuthConfig } from '../../config/auth.config';
import { SafeUserDto, toSafeUser } from '../users/dto/safe-user.dto';
import { UserRole } from '../users/enums/user-role.enum';
import { normalizeEmail, UsersService } from '../users/users.service';
import {
  INVALID_CREDENTIALS_MESSAGE,
  JWT_ALGORITHM,
} from './constants/auth.constants';
import { AuthResponseDto } from './dto/auth-response.dto';
import { LoginDto } from './dto/login.dto';
import { SignupDto } from './dto/signup.dto';
import { JwtPayload } from './interfaces/jwt-payload.interface';

@Injectable()
export class AuthService {
  private readonly bcryptRounds: number;
  private dummyPasswordHashPromise: Promise<string>;

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    configService: ConfigService,
  ) {
    const authConfig = configService.getOrThrow<AuthConfig>('auth');
    this.bcryptRounds = authConfig.bcryptRounds;
    // Pre-hash a dummy value at matching cost to equalize login timing on unknown emails
    this.dummyPasswordHashPromise = bcrypt.hash(
      'krikbuzz-timing-equalization-placeholder',
      this.bcryptRounds,
    );
  }

  async signup(dto: SignupDto): Promise<AuthResponseDto> {
    const normalizedEmail = normalizeEmail(dto.email);
    const passwordHash = await bcrypt.hash(dto.password, this.bcryptRounds);

    const user = await this.usersService.createUser({
      name: dto.name.trim(),
      email: normalizedEmail,
      passwordHash,
      // Always enforce FAN role on public signup
      role: UserRole.FAN,
    });

    const token = await this.signAccessToken(user.id, user.role);
    return {
      token,
      user: toSafeUser(user),
    };
  }

  async login(dto: LoginDto): Promise<AuthResponseDto> {
    const normalizedEmail = normalizeEmail(dto.email);
    const user = await this.usersService.findByEmailWithPassword(normalizedEmail);

    if (!user) {
      const dummyHash = await this.dummyPasswordHashPromise;
      await bcrypt.compare(dto.password, dummyHash);
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    const passwordMatches = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordMatches) {
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    const token = await this.signAccessToken(user.id, user.role);
    return {
      token,
      user: toSafeUser(user),
    };
  }

  async getCurrentUser(userId: string): Promise<SafeUserDto> {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new UnauthorizedException('Authentication required');
    }
    return toSafeUser(user);
  }

  private async signAccessToken(userId: string, role: UserRole): Promise<string> {
    const payload: JwtPayload = {
      sub: userId,
      role,
    };

    return this.jwtService.signAsync(payload, {
      algorithm: JWT_ALGORITHM,
    });
  }
}
