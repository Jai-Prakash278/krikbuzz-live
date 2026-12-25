import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MatchesModule } from '../matches/matches.module';
import { PredictionsModule } from '../predictions/predictions.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { DeliveryProcessorService } from './delivery-processor.service';
import { MatchesSimulationController } from './matches-simulation.controller';
import { SimulatorSchedulerService } from './simulator-scheduler.service';

@Module({
  imports: [MatchesModule, AuthModule, PredictionsModule, RealtimeModule],
  controllers: [MatchesSimulationController],
  providers: [DeliveryProcessorService, SimulatorSchedulerService],
  exports: [DeliveryProcessorService, SimulatorSchedulerService],
})
export class SimulatorModule {}
