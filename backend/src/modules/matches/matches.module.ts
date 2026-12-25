import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DemoMatchInitializerService } from './demo-match-initializer.service';
import { Ball } from './entities/ball.entity';
import { Innings } from './entities/innings.entity';
import { Match } from './entities/match.entity';
import { Player } from './entities/player.entity';
import { Team } from './entities/team.entity';
import { BallEventBusService } from './events/ball-event-bus.service';
import { MatchesController } from './matches.controller';
import { MatchesService } from './matches.service';

@Module({
  imports: [TypeOrmModule.forFeature([Team, Player, Match, Innings, Ball])],
  controllers: [MatchesController],
  providers: [MatchesService, DemoMatchInitializerService, BallEventBusService],
  exports: [
    TypeOrmModule,
    MatchesService,
    DemoMatchInitializerService,
    BallEventBusService,
  ],
})
export class MatchesModule {}
