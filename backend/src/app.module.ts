import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { TelemetryModule } from './common/telemetry/telemetry.module';
import aiConfig from './config/ai.config';
import appConfig, { AppConfig } from './config/app.config';
import authConfig from './config/auth.config';
import databaseConfig, { DatabaseConfig } from './config/database.config';
import realtimeConfig from './config/realtime.config';
import simulatorConfig from './config/simulator.config';
import { validateEnv } from './config/env.validation';
import { AiModule } from './modules/ai/ai.module';
import { AuthModule } from './modules/auth/auth.module';
import { ChatModule } from './modules/chat/chat.module';
import { CommentaryModule } from './modules/commentary/commentary.module';
import { HealthModule } from './modules/health/health.module';
import { MatchAnalyticsModule } from './modules/match-analytics/match-analytics.module';
import { MatchQaModule } from './modules/match-qa/match-qa.module';
import { MatchesModule } from './modules/matches/matches.module';
import { PredictionsModule } from './modules/predictions/predictions.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { SimulatorModule } from './modules/simulator/simulator.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: ['.env'],
      load: [appConfig, authConfig, databaseConfig, simulatorConfig, realtimeConfig, aiConfig],
      validate: validateEnv,
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const app = configService.getOrThrow<AppConfig>('app');
        return [
          {
            ttl: app.throttleTtlMs,
            limit: app.throttleLimit,
          },
        ];
      },
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const db = configService.getOrThrow<DatabaseConfig>('database');
        return {
          type: 'postgres',
          url: db.url,
          ssl: db.ssl ? { rejectUnauthorized: true } : false,
          autoLoadEntities: true,
          synchronize: false,
          retryAttempts: 3,
          retryDelay: 2000,
          // Disable raw SQL parameter logging so password hashes never appear in logs
          logging: false,
          extra: {
            max: db.poolMax,
            connectionTimeoutMillis: db.connectionTimeoutMs,
            idleTimeoutMillis: db.idleTimeoutMs,
            keepAlive: true,
            keepAliveInitialDelayMillis: 10000,
          },
        };
      },
    }),
    TelemetryModule,
    HealthModule,
    UsersModule,
    AuthModule,
    MatchesModule,
    PredictionsModule,
    AiModule,
    ChatModule,
    RealtimeModule,
    CommentaryModule,
    MatchQaModule,
    MatchAnalyticsModule,
    SimulatorModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor,
    },
  ],
})
export class AppModule { }
