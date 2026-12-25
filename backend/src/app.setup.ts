import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Express } from 'express';
import helmet from 'helmet';
import { AppConfig } from './config/app.config';

export function configureApp(app: INestApplication): void {
  const configService = app.get(ConfigService);
  const appCfg = configService.get<AppConfig>('app');
  const corsOrigins = appCfg?.corsOrigins ?? ['http://localhost:5173'];

  // Explicitly configure trusted reverse-proxy hops (default false locally).
  // Never blindly trust arbitrary X-Forwarded-For headers.
  const expressApp = app.getHttpAdapter().getInstance() as Express;
  expressApp.set('trust proxy', appCfg?.trustProxy ?? false);

  app.setGlobalPrefix('api');

  app.use(helmet());

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      // Allow non-browser requests (e.g. curl, server-to-server, health probes)
      if (!origin || corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      // Omit CORS headers without throwing a 500 stack trace
      callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: false,
      },
    }),
  );

  app.enableShutdownHooks();

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Krikbuzz Live API')
    .setDescription(
      'Real-Time Cricket Match Centre with AI — REST API documentation. Phase P7 implements health, auth, matches, ball history, admin simulation, predictions, leaderboard, moderated fan chat, quota-aware AI commentary, and grounded Ask the Match Q&A.',
    )
    .setVersion('0.7.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);
}
