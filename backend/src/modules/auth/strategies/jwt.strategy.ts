import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthConfig } from '../../../config/auth.config';
import { SafeUserDto, toSafeUser } from '../../users/dto/safe-user.dto';
import { UsersService } from '../../users/users.service';
import { JWT_ALGORITHM } from '../constants/auth.constants';
import { JwtPayload } from '../interfaces/jwt-payload.interface';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    configService: ConfigService,
    private readonly usersService: UsersService,
  ) {
    const authConfig = configService.getOrThrow<AuthConfig>('auth');
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: authConfig.jwtSecret,
      algorithms: [JWT_ALGORITHM],
    });
  }

  async validate(payload: JwtPayload): Promise<SafeUserDto> {
    if (!payload || typeof payload.sub !== 'string' || !UUID_REGEX.test(payload.sub)) {
      throw new UnauthorizedException('Authentication required');
    }

    const user = await this.usersService.findById(payload.sub);
    if (!user) {
      throw new UnauthorizedException('Authentication required');
    }

    // Always resolve current role and safe profile from the database
    return toSafeUser(user);
  }
}
