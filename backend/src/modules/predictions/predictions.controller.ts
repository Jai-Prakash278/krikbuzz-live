import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { SafeUserDto } from '../users/dto/safe-user.dto';
import { UserRole } from '../users/enums/user-role.enum';
import { CreatePredictionDto } from './dto/create-prediction.dto';
import {
  MyPredictionsResponseDto,
  PredictionResponseDto,
  PredictionWindowResponseDto,
} from './dto/prediction-response.dto';
import { ParseOptionalCyclePipe } from './pipes/parse-optional-cycle.pipe';
import { PredictionsService } from './predictions.service';

@ApiTags('Predictions')
@Controller('matches/:id/predictions')
export class PredictionsController {
  constructor(private readonly predictionsService: PredictionsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.FAN)
  @Throttle({
    default: {
      limit: () => Number(process.env.PREDICTION_THROTTLE_LIMIT ?? 30),
      ttl: () => Number(process.env.PREDICTION_THROTTLE_TTL_MS ?? 60000),
    },
  })
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Submit a runs prediction for the next eligible over (FAN only)' })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiCreatedResponse({ type: PredictionResponseDto })
  @ApiUnauthorizedResponse({ description: 'Missing, invalid, or expired Bearer token' })
  @ApiForbiddenResponse({ description: 'FAN role required' })
  @ApiNotFoundResponse({ description: 'Match not found' })
  @ApiConflictResponse({
    description: 'Duplicate prediction, closed window, stale cycle, or ineligible over',
  })
  @ApiTooManyRequestsResponse({ description: 'Too many prediction attempts' })
  async submitPrediction(
    @Param('id') matchId: string,
    @CurrentUser() user: SafeUserDto | undefined,
    @Body() dto: CreatePredictionDto,
  ): Promise<PredictionResponseDto> {
    if (!user) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.predictionsService.submitPrediction(user.id, matchId, dto);
  }

  @Get('window')
  @ApiOperation({
    summary: 'Get current prediction window eligibility (supporting endpoint)',
  })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiOkResponse({ type: PredictionWindowResponseDto })
  @ApiNotFoundResponse({ description: 'Match not found' })
  async getWindow(@Param('id') matchId: string): Promise<PredictionWindowResponseDto> {
    return this.predictionsService.getPredictionWindow(matchId);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'List the authenticated user predictions for a match cycle (supporting endpoint)',
  })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiQuery({ name: 'cycleNumber', required: false, example: 1 })
  @ApiOkResponse({ type: MyPredictionsResponseDto })
  @ApiUnauthorizedResponse({ description: 'Missing, invalid, or expired Bearer token' })
  @ApiNotFoundResponse({ description: 'Match not found' })
  async getMyPredictions(
    @Param('id') matchId: string,
    @CurrentUser() user: SafeUserDto | undefined,
    @Query('cycleNumber') rawCycle?: string,
  ): Promise<MyPredictionsResponseDto> {
    if (!user) {
      throw new UnauthorizedException('Authentication required');
    }
    const cycleNumber = new ParseOptionalCyclePipe().transform(rawCycle);
    return this.predictionsService.getMyPredictions(user.id, matchId, cycleNumber);
  }
}
