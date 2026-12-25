import { Controller, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { SimulateDeliveryResponseDto } from '../matches/dto/ball-response.dto';
import { UserRole } from '../users/enums/user-role.enum';
import { DeliveryProcessorService } from './delivery-processor.service';

@ApiTags('Matches')
@Controller('matches')
export class MatchesSimulationController {
  constructor(private readonly deliveryProcessor: DeliveryProcessorService) {}

  @Post(':id/simulate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Trigger one simulated delivery (ADMIN only)' })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiOkResponse({
    type: SimulateDeliveryResponseDto,
    description: 'Committed simulated delivery and updated match state',
  })
  @ApiUnauthorizedResponse({ description: 'Missing, invalid, or expired Bearer token' })
  @ApiForbiddenResponse({ description: 'ADMIN role required' })
  @ApiNotFoundResponse({ description: 'Match not found' })
  async simulateNextDelivery(@Param('id') id: string): Promise<SimulateDeliveryResponseDto> {
    return this.deliveryProcessor.processNextDelivery(id);
  }
}
