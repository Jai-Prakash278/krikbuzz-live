import * as crypto from 'crypto';
import * as path from 'path';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as dotenv from 'dotenv';
import { Server } from 'http';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';

describe('Auth rate limiting (isolated E2E)', () => {
  let app: INestApplication<Server>;
  let dataSource: DataSource;

  beforeAll(async () => {
    dotenv.config({ path: path.resolve(__dirname, '../.env') });

    process.env.NODE_ENV = 'test';
    process.env.SIMULATOR_ENABLED = 'false';
    process.env.DEMO_INIT_ENABLED = 'false';
    process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
    process.env.JWT_EXPIRES_IN = '1h';
    process.env.BCRYPT_ROUNDS = '4';
    process.env.THROTTLE_LIMIT = '100';
    process.env.SIGNUP_THROTTLE_LIMIT = '2';
    process.env.SIGNUP_THROTTLE_TTL_MS = '60000';
    process.env.LOGIN_THROTTLE_LIMIT = '3';
    process.env.LOGIN_THROTTLE_TTL_MS = '60000';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();

    dataSource = app.get(DataSource);
    const dbCheck = await dataSource.query<Array<{ db: string }>>(
      'SELECT current_database() AS db',
    );
    if (dbCheck[0]?.db !== 'krikbuzz_live_test') {
      throw new Error(`Safety abort: expected krikbuzz_live_test, got ${dbCheck[0]?.db}`);
    }
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      const dbCheck = await dataSource.query<Array<{ db: string }>>(
        'SELECT current_database() AS db',
      );
      if (dbCheck[0]?.db === 'krikbuzz_live_test') {
        await dataSource.query('DELETE FROM "users"');
      }
    }
    if (app) {
      await app.close();
    }
  });

  it('returns HTTP 429 after exceeding signup rate limit', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Rate 1', email: 'rate1@example.com', password: 'StrongPassword123!' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Rate 2', email: 'rate2@example.com', password: 'StrongPassword123!' })
      .expect(201);

    const throttled = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Rate 3', email: 'rate3@example.com', password: 'StrongPassword123!' })
      .expect(429);

    expect((throttled.body as { statusCode: number }).statusCode).toBe(429);
  });

  it('returns HTTP 429 after exceeding login rate limit', async () => {
    for (let i = 0; i < 3; i += 1) {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'nobody@example.com', password: 'WrongPassword123!' })
        .expect(401);
    }

    const throttled = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'WrongPassword123!' })
      .expect(429);

    expect((throttled.body as { statusCode: number }).statusCode).toBe(429);
  });
});
