import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { AppConfig } from './config/app.config';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule, {
    bufferLogs: false,
  });

  configureApp(app);

  const configService = app.get(ConfigService);
  const { port, nodeEnv } = configService.getOrThrow<AppConfig>('app');

  await app.listen(port, '0.0.0.0');
  logger.log(`Krikbuzz Live API running on http://0.0.0.0:${port}/api (${nodeEnv})`);
  logger.log(`Swagger documentation available at http://localhost:${port}/api/docs`);
}

bootstrap().catch((error: unknown) => {
  const logger = new Logger('Bootstrap');
  logger.error('Failed to start Krikbuzz Live API', error instanceof Error ? error.stack : String(error));
  process.exit(1);
});
