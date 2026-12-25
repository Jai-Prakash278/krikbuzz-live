import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { SafeUserDto } from '../users/dto/safe-user.dto';
import { AuthService } from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { AuthResponseDto } from './dto/auth-response.dto';
import { LoginDto } from './dto/login.dto';
import { SignupDto } from './dto/signup.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('signup')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({
    default: {
      limit: () => Number(process.env.SIGNUP_THROTTLE_LIMIT ?? 5),
      ttl: () => Number(process.env.SIGNUP_THROTTLE_TTL_MS ?? 60000),
    },
  })
  @ApiOperation({ summary: 'Register a new FAN account' })
  @ApiCreatedResponse({ type: AuthResponseDto, description: 'Account created successfully' })
  @ApiConflictResponse({ description: 'Email is already registered' })
  @ApiTooManyRequestsResponse({ description: 'Too many signup attempts' })
  async signup(@Body() dto: SignupDto): Promise<AuthResponseDto> {
    return this.authService.signup(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: {
      limit: () => Number(process.env.LOGIN_THROTTLE_LIMIT ?? 10),
      ttl: () => Number(process.env.LOGIN_THROTTLE_TTL_MS ?? 60000),
    },
  })
  @ApiOperation({ summary: 'Authenticate with email and password' })
  @ApiOkResponse({ type: AuthResponseDto, description: 'Login successful' })
  @ApiUnauthorizedResponse({ description: 'Invalid email or password' })
  @ApiTooManyRequestsResponse({ description: 'Too many login attempts' })
  async login(@Body() dto: LoginDto): Promise<AuthResponseDto> {
    return this.authService.login(dto);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get the currently authenticated user profile (supporting endpoint)' })
  @ApiOkResponse({ type: SafeUserDto, description: 'Authenticated user profile' })
  @ApiUnauthorizedResponse({ description: 'Missing, invalid, or expired token' })
  async getMe(@CurrentUser() user: SafeUserDto | undefined): Promise<SafeUserDto> {
    if (!user) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.authService.getCurrentUser(user.id);
  }
}
