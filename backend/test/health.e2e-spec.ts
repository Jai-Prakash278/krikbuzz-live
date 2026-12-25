import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { Server } from 'http';
import { configureApp } from '../src/app.setup';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import appConfig from '../src/config/app.config';
import { HealthModule } from '../src/modules/health/health.module';

describe('Health endpoint (integration/contract)', () => {
  let app: INestApplication<Server>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [appConfig],
        }),
        ThrottlerModule.forRoot([{ ttl: 60000, limit: 100 }]),
        HealthModule,
      ],
      providers: [
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('GET /api/health returns HTTP 200 and exact { status: "ok" }', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect('Content-Type', /application\/json/);

    expect(response.body).toStrictEqual({ status: 'ok' });
    // Helmet security header check
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('GET /api/does-not-exist returns consistent 404 JSON error without stack trace', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/does-not-exist')
      .expect(404);

    const body = response.body as Record<string, unknown>;
    expect(body.statusCode).toBe(404);
    expect(body.path).toBe('/api/does-not-exist');
    expect(typeof body.timestamp).toBe('string');
    expect(body.stack).toBeUndefined();
  });
});
