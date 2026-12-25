import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppConfig } from './config/app.config';

export function configureApp(app: INestApplication): void {
  const configService = app.get(ConfigService);
  const appCfg = configService.get<AppConfig>('app');
  const corsOrigins = appCfg?.corsOrigins ?? ['http://localhost:5173'];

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
        enableImplicitConversion: true,
      },
    }),
  );

  app.enableShutdownHooks();

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Krikbuzz Live API')
    .setDescription(
      'Real-Time Cricket Match Centre with AI — REST API documentation. Phase P1 implements GET /api/health.',
    )
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);
}
