import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiModule } from '../ai/ai.module';
import { AuthModule } from '../auth/auth.module';
import { MatchesModule } from '../matches/matches.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { ChatController } from './chat.controller';
import { ChatRateLimitService } from './chat-rate-limit.service';
import { ChatService } from './chat.service';
import { ChatMessage } from './entities/chat-message.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([ChatMessage]),
    MatchesModule,
    AuthModule,
    AiModule,
    RealtimeModule,
  ],
  controllers: [ChatController],
  providers: [ChatService, ChatRateLimitService],
  exports: [ChatService, ChatRateLimitService, TypeOrmModule],
})
export class ChatModule {}
