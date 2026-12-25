import { Module } from '@nestjs/common';
import { MatchesModule } from '../matches/matches.module';
import { RealtimeConnectionRegistry } from './services/realtime-connection.registry';
import { RealtimeGatewayService } from './services/realtime-gateway.service';

@Module({
  imports: [MatchesModule],
  providers: [RealtimeConnectionRegistry, RealtimeGatewayService],
  exports: [RealtimeGatewayService, RealtimeConnectionRegistry],
})
export class RealtimeModule {}
