import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ParseOptionalCyclePipe } from '../predictions/pipes/parse-optional-cycle.pipe';
import { WormChartResponseDto } from './dto/worm-chart.dto';
import { WormChartService } from './worm-chart.service';

@ApiTags('Match Analytics')
@Controller('matches/:id/worm')
export class WormChartController {
  constructor(private readonly wormChartService: WormChartService) {}

  @Get()
  @ApiOperation({
    summary: 'Get snapshot-consistent Worm Chart progression data for a match cycle',
  })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiQuery({ name: 'cycleNumber', required: false, example: 14 })
  @ApiResponse({ status: 200, type: WormChartResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid or duplicate cycleNumber query parameter' })
  @ApiResponse({ status: 404, description: 'Match or cycle not found' })
  async getWormChart(
    @Param('id') matchId: string,
    @Query('cycleNumber') rawCycle?: string,
  ): Promise<WormChartResponseDto> {
    const cycleNumber = new ParseOptionalCyclePipe().transform(rawCycle);
    return this.wormChartService.getWormChart(matchId, cycleNumber);
  }
}
