import * as crypto from 'crypto';
import * as path from 'path';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as dotenv from 'dotenv';
import { Server } from 'http';
import request from 'supertest';
import { DataSource, EntityManager } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { seedAdmin } from '../src/database/seeds/seed-admin';
import { DemoMatchInitializerService } from '../src/modules/matches/demo-match-initializer.service';
import { BallDto, BallsListResponseDto, SimulateDeliveryResponseDto } from '../src/modules/matches/dto/ball-response.dto';
import { MatchesListResponseDto } from '../src/modules/matches/dto/match-response.dto';
import { Ball } from '../src/modules/matches/entities/ball.entity';
import { Match } from '../src/modules/matches/entities/match.entity';
import { Player } from '../src/modules/matches/entities/player.entity';
import { Team } from '../src/modules/matches/entities/team.entity';
import { DeliveryOutcome, MatchStatus } from '../src/modules/matches/enums/match.enums';
import { BallCommittedEvent } from '../src/modules/matches/events/ball-committed.event';
import { BallEventBusService } from '../src/modules/matches/events/ball-event-bus.service';
import { DeliveryProcessorService } from '../src/modules/simulator/delivery-processor.service';
import { SimulatorSchedulerService } from '../src/modules/simulator/simulator-scheduler.service';

describe('Matches, Ball History & Simulator (live PostgreSQL E2E)', () => {
  let app: INestApplication<Server>;
  let dataSource: DataSource;
  let demoInitializer: DemoMatchInitializerService;
  let deliveryProcessor: DeliveryProcessorService;
  let eventBus: BallEventBusService;
  let scheduler: SimulatorSchedulerService;
  let adminToken: string;
  let fanToken: string;

  async function assertTestDatabase(): Promise<void> {
    const dbCheck = await dataSource.query<Array<{ db: string }>>(
      'SELECT current_database() AS db',
    );
    if (dbCheck[0]?.db !== 'krikbuzz_live_test') {
      throw new Error(
        `Safety abort: expected krikbuzz_live_test, connected to ${dbCheck[0]?.db}`,
      );
    }
  }

  async function resetMatchTables(): Promise<void> {
    await assertTestDatabase();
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

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();

    dataSource = app.get(DataSource);
    demoInitializer = app.get(DemoMatchInitializerService);
    deliveryProcessor = app.get(DeliveryProcessorService);
    eventBus = app.get(BallEventBusService);
    scheduler = app.get(SimulatorSchedulerService);

    await assertTestDatabase();
  });

  beforeEach(async () => {
    await resetMatchTables();

    // Seed ADMIN and FAN tokens for auth checks
    await seedAdmin(dataSource, {
      name: 'Sim Admin',
      email: 'sim-admin@example.com',
      password: 'AdminPassword123!',
      bcryptRounds: 4,
    });
    const adminLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'sim-admin@example.com', password: 'AdminPassword123!' })
      .expect(200);
    adminToken = (adminLogin.body as { token: string }).token;

    const fanSignup = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Sim Fan', email: 'sim-fan@example.com', password: 'FanPassword123!' })
      .expect(201);
    fanToken = (fanSignup.body as { token: string }).token;
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await resetMatchTables();
    }
    if (app) {
      await app.close();
    }
  });

  it('keeps automatic scheduler disabled in test environment', () => {
    expect(scheduler.isRunning()).toBe(false);
  });

  it('initializes demo match idempotently and safely under concurrency without resetting progress', async () => {
    await Promise.all([
      demoInitializer.initializeDemoMatch(),
      demoInitializer.initializeDemoMatch(),
      demoInitializer.initializeDemoMatch(),
    ]);

    expect(await dataSource.getRepository(Team).count()).toBe(2);
    expect(await dataSource.getRepository(Player).count()).toBe(22);
    expect(await dataSource.getRepository(Match).count()).toBe(1);

    // Advance one delivery and re-run initialization -> must NOT reset progress!
    await deliveryProcessor.processNextDelivery('demo', {
      outcomeOverride: DeliveryOutcome.FOUR,
    });
    await demoInitializer.initializeDemoMatch();

    const match = await dataSource.getRepository(Match).findOneByOrFail({ id: 'demo' });
    expect(match.lastSeq).toBe(1);
    expect(match.currentCycle).toBe(1);
  });

  it('serializes concurrent simulation requests with zero duplicate seq or lost runs', async () => {
    await demoInitializer.initializeDemoMatch();

    const receivedEvents: number[] = [];
    const unsubscribe = eventBus.subscribe((evt: BallCommittedEvent) => {
      receivedEvents.push(evt.seq);
    });

    try {
      const results = await Promise.all([
        deliveryProcessor.processNextDelivery('demo', { outcomeOverride: DeliveryOutcome.FOUR }),
        deliveryProcessor.processNextDelivery('demo', { outcomeOverride: DeliveryOutcome.SINGLE }),
        deliveryProcessor.processNextDelivery('demo', { outcomeOverride: DeliveryOutcome.DOUBLE }),
        deliveryProcessor.processNextDelivery('demo', { outcomeOverride: DeliveryOutcome.SIX }),
        deliveryProcessor.processNextDelivery('demo', { outcomeOverride: DeliveryOutcome.DOT }),
      ]);

      const seqs = results.map((r) => r.ball.seq).sort((a, b) => a - b);
      expect(seqs).toStrictEqual([1, 2, 3, 4, 5]);
      expect(receivedEvents).toStrictEqual([1, 2, 3, 4, 5]);

      const ballsRes = await request(app.getHttpServer())
        .get('/api/matches/demo/balls?since=0')
        .expect(200);
      const { balls } = ballsRes.body as BallsListResponseDto;
      expect(balls).toHaveLength(5);
      expect(balls.map((b) => b.seq)).toStrictEqual([1, 2, 3, 4, 5]);
      expect(typeof balls[0].seq).toBe('number');

      const totalRuns = balls.reduce((sum, b) => sum + b.totalRuns, 0);
      expect(totalRuns).toBe(13);
      expect(balls[balls.length - 1].scoreAfter).toBe(13);
    } finally {
      unsubscribe();
    }
  });

  it('rolls back cleanly and does not emit BallCommittedEvent on persistence failure', async () => {
    await demoInitializer.initializeDemoMatch();

    const events: number[] = [];
    const unsubscribe = eventBus.subscribe((evt) => events.push(evt.seq));

    try {
      // Force failure when updating Innings AFTER Ball INSERT inside the same transaction
      // to prove PostgreSQL rolls back the Ball row and no BallCommittedEvent is emitted.
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const originalSave = EntityManager.prototype.save;
      const saveSpy = jest
        .spyOn(EntityManager.prototype, 'save')
        .mockImplementation(async function (this: EntityManager, ...args: unknown[]) {
          const entity = args.length === 1 ? args[0] : args[1];
          if (entity && typeof entity === 'object' && 'totalRuns' in entity && 'legalBalls' in entity) {
            throw new Error('Simulated DB write failure during innings update');
          }
          return (originalSave as (...a: unknown[]) => Promise<unknown>).apply(this, args);
        });

      await expect(
        deliveryProcessor.processNextDelivery('demo', { outcomeOverride: DeliveryOutcome.FOUR }),
      ).rejects.toThrow(/Simulated DB write failure/);
      saveSpy.mockRestore();

      expect(events).toStrictEqual([]);
      expect(await dataSource.getRepository(Ball).count()).toBe(0);
      const match = await dataSource.getRepository(Match).findOneByOrFail({ id: 'demo' });
      expect(match.lastSeq).toBe(0);
    } finally {
      unsubscribe();
    }
  });

  it('transitions across innings, completes match, and cycles continuously preserving seq & history', async () => {
    await demoInitializer.initializeDemoMatch();

    // Bowl 10 wickets to end innings 1 quickly with score 0
    for (let i = 0; i < 10; i += 1) {
      await deliveryProcessor.processNextDelivery('demo', {
        outcomeOverride: DeliveryOutcome.WICKET,
      });
    }

    const matchAfterInn1 = await request(app.getHttpServer()).get('/api/matches/demo').expect(200);
    expect((matchAfterInn1.body as { currentInningsNumber: number; targetRuns: number }).currentInningsNumber).toBe(2);
    expect((matchAfterInn1.body as { targetRuns: number }).targetRuns).toBe(1);

    // First delivery of innings 2 scores 4 -> chases target 1 immediately -> match COMPLETED!
    const winningBall = await deliveryProcessor.processNextDelivery('demo', {
      outcomeOverride: DeliveryOutcome.FOUR,
    });
    expect(winningBall.ball.seq).toBe(11);
    expect(winningBall.match.status).toBe(MatchStatus.COMPLETED);
    expect(winningBall.match.resultSummary).toBe('Australia won by 10 wickets');

    // Next delivery automatically starts cycle 2 WITHOUT resetting seq!
    const cycle2Ball = await deliveryProcessor.processNextDelivery('demo', {
      outcomeOverride: DeliveryOutcome.SINGLE,
    });
    expect(cycle2Ball.ball.seq).toBe(12);
    expect(cycle2Ball.ball.cycleNumber).toBe(2);
    expect(cycle2Ball.ball.inningsNumber).toBe(1);
    expect(cycle2Ball.match.status).toBe(MatchStatus.LIVE);
    expect(cycle2Ball.match.currentCycle).toBe(2);

    // All historical balls from cycle 1 remain retrievable via ?since=0
    const allBalls = await request(app.getHttpServer())
      .get('/api/matches/demo/balls?since=0')
      .expect(200);
    expect((allBalls.body as BallsListResponseDto).balls).toHaveLength(12);
    expect((allBalls.body as BallsListResponseDto).balls.map((b: BallDto) => b.seq)).toStrictEqual(
      Array.from({ length: 12 }, (_, i) => i + 1),
    );
  });

  it('enforces GET /api/matches, /balls contracts, since validation, and RBAC on POST /simulate', async () => {
    await demoInitializer.initializeDemoMatch();

    // GET /api/matches includes demo
    const matchesRes = await request(app.getHttpServer()).get('/api/matches').expect(200);
    const matchesBody = matchesRes.body as MatchesListResponseDto;
    const demo = matchesBody.matches.find((m) => m.id === 'demo');
    expect(demo).toBeDefined();
    expect(demo?.latestSeq).toBe(0);
    expect(demo?.overs).toBe('0.0');

    // Empty balls response has exact top-level shape
    const emptyRes = await request(app.getHttpServer())
      .get('/api/matches/demo/balls?since=0')
      .expect(200);
    expect(emptyRes.body).toStrictEqual({ balls: [] });

    // Invalid since values return HTTP 400
    for (const badSince of ['-1', '1.5', 'abc', '1e2', '']) {
      await request(app.getHttpServer())
        .get(`/api/matches/demo/balls?since=${encodeURIComponent(badSince)}`)
        .expect(400);
    }

    // Unknown match returns HTTP 404
    await request(app.getHttpServer()).get('/api/matches/unknown').expect(404);
    await request(app.getHttpServer()).get('/api/matches/unknown/balls').expect(404);

    // POST /api/matches/:id/simulate RBAC
    await request(app.getHttpServer()).post('/api/matches/demo/simulate').expect(401);
    await request(app.getHttpServer())
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/matches/unknown/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);

    // ADMIN simulation succeeds
    const simRes = await request(app.getHttpServer())
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const simBody = simRes.body as SimulateDeliveryResponseDto;
    expect(simBody.ball.seq).toBe(1);
    expect(simBody.match.latestSeq).toBe(1);

    // Replaying with since=1 returns empty array
    const afterRes = await request(app.getHttpServer())
      .get('/api/matches/demo/balls?since=1')
      .expect(200);
    expect(afterRes.body).toStrictEqual({ balls: [] });
  });
});
