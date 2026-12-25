import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { MatchesModule } from '../matches/matches.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { CommentaryController } from './commentary.controller';
import { CommentaryWorkerService } from './commentary-worker.service';

@Module({
  imports: [MatchesModule, AiModule, RealtimeModule],
  controllers: [CommentaryController],
  providers: [CommentaryWorkerService],
  exports: [CommentaryWorkerService],
})
export class CommentaryModule {}
