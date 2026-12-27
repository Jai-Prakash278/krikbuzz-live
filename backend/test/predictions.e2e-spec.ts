import * as crypto from 'crypto';
import * as path from 'path';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as dotenv from 'dotenv';
import { Server } from 'http';
import request from 'supertest';
import { DataSource, EntityManager } from 'typeorm';
import { WebSocket } from 'ws';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { seedAdmin } from '../src/database/seeds/seed-admin';
import { DemoMatchInitializerService } from '../src/modules/matches/demo-match-initializer.service';
import { DeliveryOutcome } from '../src/modules/matches/enums/match.enums';
import { BallEventBusService } from '../src/modules/matches/events/ball-event-bus.service';
import { LeaderboardResponseDto } from '../src/modules/predictions/dto/leaderboard-response.dto';
import {
  MyPredictionsResponseDto,
  PredictionWindowResponseDto,
} from '../src/modules/predictions/dto/prediction-response.dto';
import { Prediction } from '../src/modules/predictions/entities/prediction.entity';
import {
  PredictionBucket,
  PredictionStatus,
} from '../src/modules/predictions/enums/prediction.enums';
import { DeliveryProcessorService } from '../src/modules/simulator/delivery-processor.service';

interface WsMsg {
  type: string;
  matchId?: string;
  cycleNumber?: number;
  seq?: number;
  leaderboard?: Array<{ userId: string; name: string; points: number; rank: number }>;
  innings?: number | null;
  over?: number | null;
  isOpen?: boolean;
}

describe('Predictions, Settlement & Leaderboard (live PostgreSQL E2E)', () => {
  let app: INestApplication<Server>;
  let dataSource: DataSource;
  let demoInitializer: DemoMatchInitializerService;
  let deliveryProcessor: DeliveryProcessorService;
  let eventBus: BallEventBusService;
  let baseWsUrl: string;
  let fan1Token: string;
  let fan1Id: string;
  let fan2Token: string;
  let fan2Id: string;
  let fan3Token: string;
  let adminToken: string;

  async function resetDb(): Promise<void> {
    const dbCheck = await dataSource.query<Array<{ db: string }>>(
      'SELECT current_database() AS db',
    );
    if (dbCheck[0]?.db !== 'krikbuzz_live_test') {
      throw new Error(`Safety abort: expected krikbuzz_live_test, got ${dbCheck[0]?.db}`);
    }
    await dataSource.query('DELETE FROM "chat_messages"');
    await dataSource.query('DELETE FROM "predictions"');
    await dataSource.query('DELETE FROM "innings_summaries"');
    await dataSource.query('DELETE FROM "balls"');
    await dataSource.query('DELETE FROM "innings"');
    await dataSource.query('DELETE FROM "matches"');
    await dataSource.query('DELETE FROM "players"');
    await dataSource.query('DELETE FROM "teams"');
    await dataSource.query('DELETE FROM "users"');
    eventBus.resetMatch('demo');
  }

  beforeAll(async () => {
    dotenv.config({ path: path.resolve(__dirname, '../.env') });

    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
    process.env.JWT_EXPIRES_IN = '1h';
    process.env.BCRYPT_ROUNDS = '4';
    process.env.SIMULATOR_ENABLED = 'false';
    process.env.DEMO_INIT_ENABLED = 'false';
    process.env.THROTTLE_LIMIT = '1000';
    process.env.SIGNUP_THROTTLE_LIMIT = '1000';
    process.env.LOGIN_THROTTLE_LIMIT = '1000';
    process.env.PREDICTION_THROTTLE_LIMIT = '1000';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.listen(0);

    const address = app.getHttpServer().address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected TCP port address');
    }
    baseWsUrl = `ws://127.0.0.1:${address.port}`;

    dataSource = app.get(DataSource);
    demoInitializer = app.get(DemoMatchInitializerService);
    deliveryProcessor = app.get(DeliveryProcessorService);
    eventBus = app.get(BallEventBusService);
  });

  beforeEach(async () => {
    await resetDb();
    await demoInitializer.initializeDemoMatch();

    const s1 = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Alice Fan', email: 'alice@example.com', password: 'Password123!' })
      .expect(201);
    fan1Token = (s1.body as { token: string }).token;
    fan1Id = (s1.body as { user: { id: string } }).user.id;

    const s2 = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Bob Fan', email: 'bob@example.com', password: 'Password123!' })
      .expect(201);
    fan2Token = (s2.body as { token: string }).token;
    fan2Id = (s2.body as { user: { id: string } }).user.id;

    const s3 = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Cara Fan', email: 'cara@example.com', password: 'Password123!' })
      .expect(201);
    fan3Token = (s3.body as { token: string }).token;

    await seedAdmin(dataSource, {
      name: 'Match Admin',
      email: 'pred-admin@example.com',
      password: 'AdminPassword123!',
      bcryptRounds: 4,
    });
    const adm = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'pred-admin@example.com', password: 'AdminPassword123!' })
      .expect(200);
    adminToken = (adm.body as { token: string }).token;
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await resetDb();
    }
    if (app) {
      await app.close();
    }
  });

  it('enforces auth/RBAC, DTO validation, window rules, duplicate rejection, and concurrency safety', async () => {
    // Window starts open at innings 1, over 0
    const winRes = await request(app.getHttpServer())
      .get('/api/matches/demo/predictions/window')
      .expect(200);
    expect(winRes.body as PredictionWindowResponseDto).toStrictEqual({
      matchId: 'demo',
      cycleNumber: 1,
      innings: 1,
      over: 0,
      isOpen: true,
      allowedBuckets: ['0-5', '6-10', '11+'],
    });

    // Empty leaderboard initially
    const emptyLb = await request(app.getHttpServer())
      .get('/api/matches/demo/leaderboard')
      .expect(200);
    expect(emptyLb.body as LeaderboardResponseDto).toStrictEqual({
      matchId: 'demo',
      cycleNumber: 1,
      leaderboard: [],
    });

    // Guest 401, ADMIN 403, unknown match 404
    await request(app.getHttpServer())
      .post('/api/matches/demo/predictions')
      .send({ innings: 1, over: 0, bucket: '6-10' })
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ innings: 1, over: 0, bucket: '6-10' })
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/matches/unknown/predictions')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ innings: 1, over: 0, bucket: '6-10' })
      .expect(404);

    // Invalid DTOs -> 400
    await request(app.getHttpServer())
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ innings: 1, over: 0, bucket: '99+' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ innings: 1, over: 20, bucket: '6-10' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ innings: 1, over: 0, bucket: '6-10', points: 100 })
      .expect(400);

    // Arbitrary future over or stale cycle -> 409
    await request(app.getHttpServer())
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ innings: 1, over: 5, bucket: '6-10' })
      .expect(409);
    await request(app.getHttpServer())
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ innings: 1, over: 0, bucket: '6-10', cycleNumber: 9 })
      .expect(409);

    // Concurrent duplicate submission from same fan -> exactly one 201, rest 409
    const dupResponses = await Promise.all([
      request(app.getHttpServer())
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ innings: 1, over: 0, bucket: '6-10' }),
      request(app.getHttpServer())
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ innings: 1, over: 0, bucket: '6-10' }),
      request(app.getHttpServer())
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ innings: 1, over: 0, bucket: '0-5' }),
    ]);
    expect(dupResponses.map((r) => r.status).sort()).toStrictEqual([201, 409, 409]);
    expect(await dataSource.getRepository(Prediction).count({ where: { userId: fan1Id } })).toBe(1);

    // First illegal delivery (WIDE) locks over 0 immediately -> fan2 cannot predict over 0!
    await deliveryProcessor.processNextDelivery('demo', {
      outcomeOverride: DeliveryOutcome.WIDE,
    });
    await request(app.getHttpServer())
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ innings: 1, over: 0, bucket: '6-10' })
      .expect(409);

    // Window is now open for over 1
    const winAfterWide = await request(app.getHttpServer())
      .get('/api/matches/demo/predictions/window')
      .expect(200);
    expect((winAfterWide.body as PredictionWindowResponseDto).over).toBe(1);
  });

  it('settles completed overs with extras (10/3/0), ranks leaderboard, and broadcasts WS events', async () => {
    // Open native WS listener before predictions & deliveries
    const ws = new WebSocket(`${baseWsUrl}/ws?matchId=demo&since=0`);
    const wsMessages: WsMsg[] = [];
    await new Promise<void>((res, rej) => {
      ws.once('open', () => res());
      ws.once('error', rej);
    });
    ws.on('message', (raw: Buffer | string) => {
      const text = typeof raw === 'string' ? raw : raw.toString('utf8');
      wsMessages.push(JSON.parse(text) as WsMsg);
    });

    try {
      // Target over 0: actual runs will be WIDE(1) + FOUR(4) + SINGLE(1) + DOT(0) + DOT(0) + DOT(0) + SINGLE(1) = 7 ("6-10")
      await request(app.getHttpServer())
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ innings: 1, over: 0, bucket: '6-10' }) // exact -> 10 pts
        .expect(201);
      await request(app.getHttpServer())
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan2Token}`)
        .send({ innings: 1, over: 0, bucket: '0-5' }) // adjacent -> 3 pts
        .expect(201);

      // Submit prediction for over 1 too while over 0 runs (testing incomplete-over cancellation later)
      const overOutcomes = [
        DeliveryOutcome.WIDE, // illegal +1
        DeliveryOutcome.FOUR, // legal 1, total 5
        DeliveryOutcome.SINGLE, // legal 2, total 6
        DeliveryOutcome.DOT, // legal 3
        DeliveryOutcome.DOT, // legal 4
        DeliveryOutcome.DOT, // legal 5 (still PENDING!)
      ];
      for (const out of overOutcomes) {
        await deliveryProcessor.processNextDelivery('demo', { outcomeOverride: out });
      }

      // Not settled yet after 5 legal balls!
      const beforeSixth = await request(app.getHttpServer())
        .get('/api/matches/demo/leaderboard')
        .expect(200);
      expect((beforeSixth.body as LeaderboardResponseDto).leaderboard).toStrictEqual([]);

      // Cara submits for over 1 (bucket 11+) while over 0 is in progress
      await request(app.getHttpServer())
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan3Token}`)
        .send({ innings: 1, over: 1, bucket: '11+' })
        .expect(201);

      // 6th legal ball completes over 0 -> actualRuns = 7 ("6-10") -> settles Alice(10), Bob(3)!
      await deliveryProcessor.processNextDelivery('demo', {
        outcomeOverride: DeliveryOutcome.SINGLE,
      });
      await new Promise((r) => setTimeout(r, 150));

      const lbRes = await request(app.getHttpServer())
        .get('/api/matches/demo/leaderboard')
        .expect(200);
      const lb = lbRes.body as LeaderboardResponseDto;
      expect(lb.cycleNumber).toBe(1);
      expect(lb.leaderboard).toHaveLength(2);
      expect(lb.leaderboard[0]).toMatchObject({
        rank: 1,
        userId: fan1Id,
        name: 'Alice Fan',
        points: 10,
        totalPredictions: 1,
        correctPredictions: 1,
        adjacentPredictions: 0,
        incorrectPredictions: 0,
      });
      expect(lb.leaderboard[1]).toMatchObject({
        rank: 2,
        userId: fan2Id,
        name: 'Bob Fan',
        points: 3,
        totalPredictions: 1,
        correctPredictions: 0,
        adjacentPredictions: 1,
        incorrectPredictions: 0,
      });
      // Ensure no email or passwordHash exposed
      expect(JSON.stringify(lb)).not.toContain('alice@example.com');
      expect(JSON.stringify(lb)).not.toContain('passwordHash');

      // Check WS received exact ball seqs 1..7, prediction_window events, AND leaderboard event!
      const ballSeqs = wsMessages.filter((m) => m.type === 'ball').map((m) => m.seq);
      expect(ballSeqs).toStrictEqual([1, 2, 3, 4, 5, 6, 7]);
      const lbEvents = wsMessages.filter((m) => m.type === 'leaderboard');
      expect(lbEvents.length).toBeGreaterThanOrEqual(1);
      expect(lbEvents[lbEvents.length - 1].leaderboard?.[0].points).toBe(10);
      const winEvents = wsMessages.filter((m) => m.type === 'prediction_window');
      expect(winEvents.length).toBeGreaterThanOrEqual(1);

      // Verify /predictions/me returns only own predictions
      const aliceMe = await request(app.getHttpServer())
        .get('/api/matches/demo/predictions/me')
        .set('Authorization', `Bearer ${fan1Token}`)
        .expect(200);
      const alicePreds = (aliceMe.body as MyPredictionsResponseDto).predictions;
      expect(alicePreds).toHaveLength(1);
      expect(alicePreds[0]).toMatchObject({
        innings: 1,
        over: 0,
        bucket: PredictionBucket.SIX_TO_TEN,
        status: PredictionStatus.SETTLED,
        actualRuns: 7,
        actualBucket: PredictionBucket.SIX_TO_TEN,
        points: 10,
      });

      // Bowl 6 wickets to complete over 1 (only 4 wickets remaining in innings 1!)
      for (let i = 0; i < 6; i += 1) {
        await deliveryProcessor.processNextDelivery('demo', {
          outcomeOverride: DeliveryOutcome.WICKET,
        });
      }
      // Cara's over 1 prediction completed all 6 legal balls -> SETTLED (0 runs = "0-5", predicted "11+" -> 0 pts!)
      const caraOver1Me = await request(app.getHttpServer())
        .get('/api/matches/demo/predictions/me')
        .set('Authorization', `Bearer ${fan3Token}`)
        .expect(200);
      expect((caraOver1Me.body as MyPredictionsResponseDto).predictions[0]).toMatchObject({
        over: 1,
        status: PredictionStatus.SETTLED,
        actualRuns: 0,
        actualBucket: PredictionBucket.ZERO_TO_FIVE,
        points: 0,
      });

      // Now Cara predicts over 2 (between over 1 and over 2); innings ends after 4 more wickets -> CANCELLED!
      await request(app.getHttpServer())
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan3Token}`)
        .send({ innings: 1, over: 2, bucket: '6-10' })
        .expect(201);

      for (let i = 0; i < 4; i += 1) {
        await deliveryProcessor.processNextDelivery('demo', {
          outcomeOverride: DeliveryOutcome.WICKET,
        });
      }
      const caraMe = await request(app.getHttpServer())
        .get('/api/matches/demo/predictions/me')
        .set('Authorization', `Bearer ${fan3Token}`)
        .expect(200);
      const caraOver2 = (caraMe.body as MyPredictionsResponseDto).predictions.find(
        (p) => p.over === 2,
      );
      expect(caraOver2?.status).toBe(PredictionStatus.CANCELLED);
      expect(caraOver2?.points).toBeNull();
    } finally {
      ws.close();
    }
  });

  it('rolls back settlement and emits no leaderboard event if transaction fails', async () => {
    const ws = new WebSocket(`${baseWsUrl}/ws?matchId=demo&since=0`);
    const lbEvents: WsMsg[] = [];
    await new Promise<void>((res, rej) => {
      ws.once('open', () => res());
      ws.once('error', rej);
    });
    ws.on('message', (raw: Buffer | string) => {
      const msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8')) as WsMsg;
      if (msg.type === 'leaderboard') lbEvents.push(msg);
    });

    try {
      await request(app.getHttpServer())
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ innings: 1, over: 0, bucket: '0-5' })
        .expect(201);

      for (let i = 0; i < 5; i += 1) {
        await deliveryProcessor.processNextDelivery('demo', {
          outcomeOverride: DeliveryOutcome.DOT,
        });
      }

      // Fail on the 6th ball's match save AFTER settlement UPDATE runs inside the transaction
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const originalSave = EntityManager.prototype.save;
      const saveSpy = jest
        .spyOn(EntityManager.prototype, 'save')
        .mockImplementation(async function (this: EntityManager, ...args: unknown[]) {
          const entity = args.length === 1 ? args[0] : args[1];
          if (entity && typeof entity === 'object' && 'lastSeq' in entity && 'currentCycle' in entity) {
            throw new Error('Simulated match save failure');
          }
          return (originalSave as (...a: unknown[]) => Promise<unknown>).apply(this, args);
        });

      await expect(
        deliveryProcessor.processNextDelivery('demo', { outcomeOverride: DeliveryOutcome.DOT }),
      ).rejects.toThrow(/Simulated match save failure/);
      saveSpy.mockRestore();

      await new Promise((r) => setTimeout(r, 100));
      expect(lbEvents).toHaveLength(0);

      // Prediction must still be PENDING!
      const pred = await dataSource.getRepository(Prediction).findOneByOrFail({ userId: fan1Id });
      expect(pred.status).toBe(PredictionStatus.PENDING);
      expect(pred.points).toBeNull();
    } finally {
      ws.close();
    }
  });
});
