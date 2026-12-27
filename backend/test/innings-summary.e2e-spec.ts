import type { Server } from 'http';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { WebSocket } from 'ws';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import {
  AI_PROVIDER,
  AiProvider,
  AiProviderError,
} from '../src/modules/ai/interfaces/ai-provider.interface';
import { DemoMatchInitializerService } from '../src/modules/matches/demo-match-initializer.service';
import { DEMO_MATCH_ID } from '../src/modules/matches/demo-squads.data';
import { BallEventBusService } from '../src/modules/matches/events/ball-event-bus.service';
import { Innings } from '../src/modules/matches/entities/innings.entity';
import { Match } from '../src/modules/matches/entities/match.entity';
import { DeliveryOutcome, InningsStatus } from '../src/modules/matches/enums/match.enums';
import {
  InningsSummary,
  InningsSummarySource,
  InningsSummaryStatus,
} from '../src/modules/match-analytics/entities/innings-summary.entity';
import { InningsSummaryRateLimitService } from '../src/modules/match-analytics/innings-summary-rate-limit.service';
import { InningsSummaryService } from '../src/modules/match-analytics/innings-summary.service';
import { InningsSummaryWorkerService } from '../src/modules/match-analytics/innings-summary-worker.service';
import { RealtimeGatewayService } from '../src/modules/realtime/services/realtime-gateway.service';
import { DeliveryProcessorService } from '../src/modules/simulator/delivery-processor.service';
import { User } from '../src/modules/users/entities/user.entity';
import { UserRole } from '../src/modules/users/enums/user-role.enum';

describe('AI Innings Summary (P13.2 E2E)', () => {
  let app: INestApplication;
  let httpServer: Server;
  let dataSource: DataSource;
  let summaryService: InningsSummaryService;
  let workerService: InningsSummaryWorkerService;
  let deliveryProcessor: DeliveryProcessorService;
  let demoInitializer: DemoMatchInitializerService;
  let rateLimitService: InningsSummaryRateLimitService;
  let ballEventBus: BallEventBusService;
  let realtimeGateway: RealtimeGatewayService;
  let jwtService: JwtService;
  let port: number;
  let fanToken: string;
  let adminToken: string;

  const generateTextMock = jest.fn<ReturnType<AiProvider['generateText']>, Parameters<AiProvider['generateText']>>();
  const isConfiguredMock = jest.fn<boolean, []>(() => true);

  const mockAiProvider: AiProvider = {
    providerName: 'mock-gemini',
    isConfigured: isConfiguredMock,
    generateText: generateTextMock,
  };

  async function resetTestDb() {
    const [row] = await dataSource.query<Array<{ db: string }>>('SELECT current_database() AS db');
    if (row.db !== 'krikbuzz_live_test') {
      throw new Error(`Refusing destructive reset on non-test DB: ${row.db}`);
    }
    await dataSource.query(
      'TRUNCATE TABLE "innings_summaries", "chat_messages", "predictions", "balls", "innings", "matches", "players", "teams", "users", "ai_quota_usage" CASCADE',
    );
    ballEventBus.resetMatch(DEMO_MATCH_ID);
    rateLimitService.resetAll();
  }

  async function completeFirstInningsViaSimulator(): Promise<{ innings: Innings; finalSeq: number }> {
    let finalSeq = 0;
    for (let i = 0; i < 15; i += 1) {
      const res = await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, {
        outcomeOverride: i < 10 ? DeliveryOutcome.WICKET : DeliveryOutcome.SINGLE,
      });
      finalSeq = res.ball.seq;
      if (res.ball.wicketsAfter >= 10) {
        break;
      }
    }
    const inn1 = await dataSource.getRepository(Innings).findOneByOrFail({
      matchId: DEMO_MATCH_ID,
      cycleNumber: 1,
      inningsNumber: 1,
    });
    expect(inn1.status).toBe(InningsStatus.COMPLETED);
    return { innings: inn1, finalSeq };
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.SIMULATOR_ENABLED = 'false';
    process.env.DEMO_INIT_ENABLED = 'false';
    process.env.AI_COMMENTARY_ENABLED = 'false';
    process.env.AI_INNINGS_SUMMARY_ENABLED = 'false';
    process.env.THROTTLE_LIMIT = '1000';
    process.env.SIGNUP_THROTTLE_LIMIT = '1000';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AI_PROVIDER)
      .useValue(mockAiProvider)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    await app.listen(0);
    httpServer = app.getHttpServer() as Server;
    const addr = httpServer.address() as { port: number };
    port = addr.port;

    dataSource = app.get(DataSource);
    summaryService = app.get(InningsSummaryService);
    workerService = app.get(InningsSummaryWorkerService);
    deliveryProcessor = app.get(DeliveryProcessorService);
    demoInitializer = app.get(DemoMatchInitializerService);
    rateLimitService = app.get(InningsSummaryRateLimitService);
    ballEventBus = app.get(BallEventBusService);
    realtimeGateway = app.get(RealtimeGatewayService);
    jwtService = app.get(JwtService);
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    isConfiguredMock.mockReturnValue(true);
    await resetTestDb();
    await demoInitializer.initializeDemoMatch();

    const userRepo = dataSource.getRepository(User);
    const fanUser = await userRepo.save(
      userRepo.create({
        name: 'Summary Fan',
        email: 'summary.fan@example.com',
        passwordHash: 'test-hash-not-used-for-jwt',
        role: UserRole.FAN,
      }),
    );
    fanToken = await jwtService.signAsync({ sub: fanUser.id, role: fanUser.role });

    const adminUser = await userRepo.save(
      userRepo.create({
        name: 'Summary Admin',
        email: 'summary.admin@example.com',
        passwordHash: 'test-hash-not-used-for-jwt',
        role: UserRole.ADMIN,
      }),
    );
    adminToken = await jwtService.signAsync({ sub: adminUser.id, role: adminUser.role });
  });

  afterAll(async () => {
    await app.close();
  });

  it('enforces DB constraints (unique, FK, 3 highlights, status/source combinations)', async () => {
    const { innings, finalSeq } = await completeFirstInningsViaSimulator();

    // Invalid highlight count (only 2) rejected
    await expect(
      dataSource.query(
        `INSERT INTO "innings_summaries" (
          "match_id","innings_id","cycle_number","innings_number","as_of_seq",
          "status","source","summary","highlights","stats_snapshot"
        ) VALUES ($1,$2,1,1,$3,'FALLBACK','TEMPLATE','Summary text','["a","b"]'::jsonb,'{}'::jsonb)`,
        [DEMO_MATCH_ID, innings.id, finalSeq],
      ),
    ).rejects.toThrow();

    // Invalid status/source combination (GENERATED with TEMPLATE) rejected
    await expect(
      dataSource.query(
        `INSERT INTO "innings_summaries" (
          "match_id","innings_id","cycle_number","innings_number","as_of_seq",
          "status","source","summary","highlights","stats_snapshot","generated_at"
        ) VALUES ($1,$2,1,1,$3,'GENERATED','TEMPLATE','Summary text','["a","b","c"]'::jsonb,'{}'::jsonb,now())`,
        [DEMO_MATCH_ID, innings.id, finalSeq],
      ),
    ).rejects.toThrow();

    // Cross-innings identity mismatch (pointing cycle 1 inn 1 row at inn 2 innings_id) rejected!
    const inn2 = await dataSource.getRepository(Innings).findOneByOrFail({
      matchId: DEMO_MATCH_ID,
      cycleNumber: 1,
      inningsNumber: 2,
    });
    await expect(
      dataSource.query(
        `INSERT INTO "innings_summaries" (
          "match_id","innings_id","cycle_number","innings_number","as_of_seq",
          "status","source","summary","highlights","stats_snapshot"
        ) VALUES ($1,$2,1,1,$3,'FALLBACK','TEMPLATE','Summary text','["a","b","c"]'::jsonb,'{}'::jsonb)`,
        [DEMO_MATCH_ID, inn2.id, finalSeq],
      ),
    ).rejects.toThrow();

    // Invalid cycle_number, innings_number, as_of_seq, empty summary, and PROCESSING without token rejected
    for (const [cycle, innNum, seq, status, sum, tokenSql, leaseSql] of [
      [0, 1, finalSeq, 'FALLBACK', 'Ok', 'NULL', 'NULL'],
      [1, 3, finalSeq, 'FALLBACK', 'Ok', 'NULL', 'NULL'],
      [1, 1, 0, 'FALLBACK', 'Ok', 'NULL', 'NULL'],
      [1, 1, finalSeq, 'FALLBACK', '   ', 'NULL', 'NULL'],
      [1, 1, finalSeq, 'PROCESSING', 'Ok', 'NULL', 'NULL'],
      [1, 1, finalSeq, 'FALLBACK', 'Ok', 'gen_random_uuid()', 'NULL'],
    ] as const) {
      await expect(
        dataSource.query(
          `INSERT INTO "innings_summaries" (
            "match_id","innings_id","cycle_number","innings_number","as_of_seq",
            "status","source","summary","highlights","stats_snapshot","processing_token","lease_expires_at"
          ) VALUES ($1,$2,$3,$4,$5,$6,'TEMPLATE',$7,'["a","b","c"]'::jsonb,'{}'::jsonb,${tokenSql},${leaseSql})`,
          [DEMO_MATCH_ID, innings.id, cycle, innNum, seq, status, sum],
        ),
      ).rejects.toThrow();
    }
  });

  it('creates deterministic FALLBACK with zero Gemini calls when no viewers are connected, supports idempotent replay & concurrent claim fencing', async () => {
    const { innings, finalSeq } = await completeFirstInningsViaSimulator();
    jest.spyOn(realtimeGateway, 'getMatchConnectionCount').mockReturnValue(0);

    await summaryService.handleCompletedInningsAuto(DEMO_MATCH_ID, 1, 1, new Date());
    await summaryService.handleCompletedInningsAuto(DEMO_MATCH_ID, 1, 1, new Date());
    expect(generateTextMock).not.toHaveBeenCalled();

    const rows = await dataSource.getRepository(InningsSummary).find({
      where: { matchId: DEMO_MATCH_ID, cycleNumber: 1 },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe(InningsSummaryStatus.FALLBACK);
    expect(rows[0].source).toBe(InningsSummarySource.TEMPLATE);
    expect(rows[0].highlights).toHaveLength(3);
    expect(rows[0].inningsId).toBe(innings.id);
    expect(rows[0].asOfSeq).toBe(finalSeq);

    // Concurrent manual claims: exactly ONE worker wins
    const [c1, c2] = await Promise.all([
      summaryService.claimJob(DEMO_MATCH_ID, 1, 1, { allowFallbackUpgrade: true }),
      summaryService.claimJob(DEMO_MATCH_ID, 1, 1, { allowFallbackUpgrade: true }),
    ]);
    const winners = [c1, c2].filter((j) => j !== null);
    expect(winners).toHaveLength(1);
    const firstWinner = winners[0];

    // Expired lease recovery hands ownership to a new token; stale winner write is rejected!
    await dataSource.query(
      `UPDATE "innings_summaries" SET "lease_expires_at" = now() - interval '10 seconds' WHERE "id" = $1`,
      [firstWinner.id],
    );
    const recovered = await summaryService.claimJob(DEMO_MATCH_ID, 1, 1, {
      allowFallbackUpgrade: true,
    });
    expect(recovered).not.toBeNull();
    expect(recovered!.recoveredExpiredLease).toBe(true);
    expect(recovered!.processingToken).not.toBe(firstWinner.processingToken);

    const staleWrite = await summaryService.finalizeFallback(firstWinner, 'STALE_WORKER');
    expect(staleWrite).toBeNull();

    // Cleanly upgrade via winning token preserving exact row ID
    generateTextMock.mockResolvedValueOnce({
      text: JSON.stringify({
        summary: 'India finished on 0/10 in 1.4 overs at 0.00 RR against Australia.',
        highlights: [
          'Australia bowled out India for 0/10 in 1.4 overs.',
          'Ten wickets fell across 10 legal deliveries.',
          'Target set for Australia is 1 run.',
        ],
      }),
      provider: 'mock-gemini',
      model: 'gemini-3.5-flash-lite',
      durationMs: 42,
    });

    const upgraded = await summaryService.executeClaimedJob(recovered!);
    expect(upgraded?.id).toBe(rows[0].id);
    expect(upgraded?.status).toBe(InningsSummaryStatus.GENERATED);
    expect(upgraded?.source).toBe(InningsSummarySource.AI);
  });

  it('handles REST GET/POST contracts, auth, incomplete innings 409, rate limit 429, reuse, and WS broadcast without advancing ball seq', async () => {
    // Public GET before any completed innings returns empty array
    const emptyRes = await request(httpServer)
      .get('/api/matches/demo/innings-summaries')
      .expect(200);
    expect(emptyRes.body).toEqual({ matchId: 'demo', cycleNumber: 1, summaries: [] });

    // Invalid cycle / unknown match
    await request(httpServer).get('/api/matches/demo/innings-summaries?cycleNumber=0').expect(400);
    await request(httpServer).get('/api/matches/nope/innings-summaries').expect(404);

    // Guest POST rejected
    await request(httpServer)
      .post('/api/matches/demo/innings-summaries/1/generate')
      .send({ cycleNumber: 1 })
      .expect(401);

    // Incomplete innings rejected with 409
    await request(httpServer)
      .post('/api/matches/demo/innings-summaries/1/generate')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ cycleNumber: 1 })
      .expect(409);

    const { finalSeq } = await completeFirstInningsViaSimulator();

    // Connect a WS client to verify summary broadcast does NOT advance ball cursor
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=${finalSeq}`);
    const receivedWsEvents: Array<Record<string, unknown>> = [];
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    ws.on('message', (raw) => {
      const text =
        typeof raw === 'string'
          ? raw
          : Buffer.isBuffer(raw)
            ? raw.toString('utf8')
            : '';
      if (!text) return;
      receivedWsEvents.push(JSON.parse(text) as Record<string, unknown>);
    });

    generateTextMock.mockRejectedValueOnce(
      new AiProviderError('PROVIDER_UNAVAILABLE', 'Simulated outage', true),
    );

    const genRes = await request(httpServer)
      .post('/api/matches/demo/innings-summaries/1/generate')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ cycleNumber: 1 })
      .expect(202);
    expect((genRes.body as { outcome: string }).outcome).toBe('QUEUED');

    // Wait briefly for async fallback finalization + WS event
    await new Promise((r) => setTimeout(r, 250));
    const listRes = await request(httpServer)
      .get('/api/matches/demo/innings-summaries?cycleNumber=1')
      .expect(200);
    const listBody = listRes.body as { summaries: Array<{ status: string; source: string }> };
    expect(listBody.summaries).toHaveLength(1);
    expect(listBody.summaries[0].status).toBe('FALLBACK');
    expect(listBody.summaries[0].source).toBe('TEMPLATE');

    // Verify WS received innings_summary and match last_seq is unchanged
    expect(receivedWsEvents.some((e) => e.type === 'innings_summary')).toBe(true);
    const matchAfter = await dataSource.getRepository(Match).findOneByOrFail({ id: DEMO_MATCH_ID });
    expect(Number(matchAfter.lastSeq)).toBe(finalSeq);

    // Rate limit (3 / 60s / user) enforces 429 on 4th attempt
    await request(httpServer)
      .post('/api/matches/demo/innings-summaries/1/generate')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ cycleNumber: 1 });
    await request(httpServer)
      .post('/api/matches/demo/innings-summaries/1/generate')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ cycleNumber: 1 });
    const throttled = await request(httpServer)
      .post('/api/matches/demo/innings-summaries/1/generate')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ cycleNumber: 1 })
      .expect(429);
    expect(throttled.headers['retry-after']).toBeDefined();

    await new Promise<void>((resolve) => {
      if (ws.readyState === WebSocket.CLOSED) {
        resolve();
        return;
      }
      ws.once('close', () => resolve());
      ws.close();
    });
  });

  it('backfills completed innings lacking summaries deterministically during recovery sweep without calling Gemini', async () => {
    await completeFirstInningsViaSimulator();
    const sweep = await workerService.runRecoverySweep();
    expect(sweep.missingBackfilled).toBe(1);
    expect(generateTextMock).not.toHaveBeenCalled();

    const rows = await dataSource.getRepository(InningsSummary).find({
      where: { matchId: DEMO_MATCH_ID, cycleNumber: 1 },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe(InningsSummaryStatus.FALLBACK);
  });

  it('prevents duplicate active calls across concurrent auto & manual triggers, protects AI summaries, and isolates viewer/match gating', async () => {
    const { finalSeq } = await completeFirstInningsViaSimulator();

    // Viewers on ANOTHER match do NOT authorize automatic AI generation for demo
    const countSpy = jest
      .spyOn(realtimeGateway, 'getMatchConnectionCount')
      .mockImplementation((mid) => (mid === 'other-match' ? 5 : 0));
    await summaryService.handleCompletedInningsAuto(DEMO_MATCH_ID, 1, 1, new Date());
    expect(generateTextMock).not.toHaveBeenCalled();

    // Stale completedAt also skips Gemini even with demo viewers connected
    countSpy.mockImplementation((mid) => (mid === DEMO_MATCH_ID ? 2 : 0));
    await summaryService.handleCompletedInningsAuto(
      DEMO_MATCH_ID,
      1,
      1,
      new Date(Date.now() - 10 * 60_000),
    );
    expect(generateTextMock).not.toHaveBeenCalled();

    // Clean summary row so we test real concurrent auto + manual claims on PENDING
    await dataSource.query('DELETE FROM "innings_summaries"');

    let releaseProvider!: () => void;
    const gate = new Promise<void>((r) => {
      releaseProvider = r;
    });
    generateTextMock.mockImplementationOnce(async () => {
      await gate;
      return {
        text: JSON.stringify({
          summary: 'India finished on 0/10 in 1.4 overs at 0.00 RR against Australia.',
          highlights: [
            'Australia bowled out India for 0/10 in 1.4 overs.',
            'Ten wickets fell across 10 legal deliveries.',
            'Target set for Australia is 1 run.',
          ],
        }),
        provider: 'mock-gemini',
        model: 'gemini-3.5-flash-lite',
        durationMs: 20,
      };
    });

    // Fire 2 concurrent auto calls + 1 manual request simultaneously
    const auto1 = summaryService.handleCompletedInningsAuto(DEMO_MATCH_ID, 1, 1, new Date());
    const auto2 = summaryService.handleCompletedInningsAuto(DEMO_MATCH_ID, 1, 1, new Date());
    await new Promise((r) => setTimeout(r, 120));

    // Manual call while auto job is PROCESSING returns 200 ALREADY_PROCESSING
    const manualWhileBusy = await request(httpServer)
      .post('/api/matches/demo/innings-summaries/1/generate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ cycleNumber: 1 })
      .expect(200);
    expect((manualWhileBusy.body as { outcome: string }).outcome).toBe('ALREADY_PROCESSING');

    // Release delayed AI call; confirm live ball scoring did NOT block and only 1 provider call fired
    const liveBallDuringAi = await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, {
      outcomeOverride: DeliveryOutcome.SINGLE,
    });
    expect(liveBallDuringAi.ball.seq).toBe(finalSeq + 1);

    releaseProvider();
    await Promise.all([auto1, auto2]);
    expect(generateTextMock).toHaveBeenCalledTimes(1);

    // Existing AI summary cannot be downgraded or regenerated
    const row = await dataSource.getRepository(InningsSummary).findOneByOrFail({
      matchId: DEMO_MATCH_ID,
      cycleNumber: 1,
      inningsNumber: 1,
    });
    await summaryService.markPendingAsFallback(row.id, 'LATE_STALE');
    await workerService.runRecoverySweep();
    const afterProtection = await dataSource.getRepository(InningsSummary).findOneByOrFail({
      id: row.id,
    });
    expect(afterProtection.status).toBe(InningsSummaryStatus.GENERATED);
    expect(afterProtection.source).toBe(InningsSummarySource.AI);

    const repeatManual = await request(httpServer)
      .post('/api/matches/demo/innings-summaries/1/generate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ cycleNumber: 1 })
      .expect(200);
    expect((repeatManual.body as { outcome: string }).outcome).toBe('ALREADY_GENERATED');
    expect(generateTextMock).toHaveBeenCalledTimes(1);

    // Public GET exposes no internal processing tokens or failure fields
    const getRes = await request(httpServer)
      .get('/api/matches/demo/innings-summaries?cycleNumber=1')
      .expect(200);
    const firstDto = (getRes.body as { summaries: Array<Record<string, unknown>> }).summaries[0];
    expect(firstDto).not.toHaveProperty('processingToken');
    expect(firstDto).not.toHaveProperty('leaseExpiresAt');
    expect(firstDto).not.toHaveProperty('failureCode');
    expect(firstDto).not.toHaveProperty('attempts');
    expect(firstDto).not.toHaveProperty('model');
  });

  it('validates ADMIN auth, DTO strictness, unknown cycle 404, invalid JSON/timeout/quota fallbacks, and WS match scoping', async () => {
    // DTO strictness & invalid params
    await request(httpServer)
      .post('/api/matches/demo/innings-summaries/3/generate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ cycleNumber: 1 })
      .expect(400);
    await request(httpServer)
      .post('/api/matches/demo/innings-summaries/1/generate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ cycleNumber: 0 })
      .expect(400);
    await request(httpServer)
      .post('/api/matches/demo/innings-summaries/1/generate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ cycleNumber: 1, unexpected: 'field' })
      .expect(400);
    await request(httpServer)
      .post('/api/matches/demo/innings-summaries/1/generate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ cycleNumber: 99 })
      .expect(404);
    await request(httpServer)
      .get('/api/matches/demo/innings-summaries?cycleNumber=99')
      .expect(200)
      .expect({ matchId: 'demo', cycleNumber: 99, summaries: [] });
    await request(httpServer).get('/api/matches/demo/innings-summaries?cycleNumber=abc').expect(400);

    // Create a second match to verify WS room isolation
    const teams = await dataSource.query<Array<{ id: string }>>('SELECT id FROM "teams" LIMIT 2');
    await dataSource.query(
      `INSERT INTO "matches" ("id","team_a_id","team_b_id","format","status","current_cycle","current_innings_number","last_seq","max_overs")
       VALUES ('other-match',$1,$2,'T20','LIVE',1,1,0,20)`,
      [teams[0].id, teams[1].id],
    );

    const { finalSeq } = await completeFirstInningsViaSimulator();

    const demoWs = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=${finalSeq}`);
    const otherWs = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=other-match&since=0`);
    const demoEvents: Array<Record<string, unknown>> = [];
    const otherEvents: Array<Record<string, unknown>> = [];

    await Promise.all([
      new Promise<void>((res, rej) => { demoWs.once('open', () => res()); demoWs.once('error', rej); }),
      new Promise<void>((res, rej) => { otherWs.once('open', () => res()); otherWs.once('error', rej); }),
    ]);
    const attach = (ws: WebSocket, bucket: Array<Record<string, unknown>>) => {
      ws.on('message', (raw) => {
        const text = typeof raw === 'string' ? raw : Buffer.isBuffer(raw) ? raw.toString('utf8') : '';
        if (text) bucket.push(JSON.parse(text) as Record<string, unknown>);
      });
    };
    attach(demoWs, demoEvents);
    attach(otherWs, otherEvents);

    // ADMIN upgrade triggers malformed JSON -> falls back cleanly with TEMPLATE
    generateTextMock.mockResolvedValueOnce({
      text: 'not valid json',
      provider: 'mock-gemini',
      model: 'gemini-3.5-flash-lite',
      durationMs: 12,
    });
    await request(httpServer)
      .post('/api/matches/demo/innings-summaries/1/generate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ cycleNumber: 1 })
      .expect(202);
    await new Promise((r) => setTimeout(r, 250));

    // Also test QUOTA_EXCEEDED and TIMEOUT fallbacks
    generateTextMock.mockRejectedValueOnce(new AiProviderError('QUOTA_EXCEEDED', 'Quota hit', false));
    await request(httpServer)
      .post('/api/matches/demo/innings-summaries/1/generate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ cycleNumber: 1 })
      .expect(202);
    await new Promise((r) => setTimeout(r, 200));

    // Reset limiter after exercising 404/malformed/quota calls (rate limit itself is tested in test 3)
    rateLimitService.resetAll();
    generateTextMock.mockRejectedValueOnce(new AiProviderError('TIMEOUT', 'Timed out', false));
    await request(httpServer)
      .post('/api/matches/demo/innings-summaries/1/generate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ cycleNumber: 1 })
      .expect(202);
    await new Promise((r) => setTimeout(r, 200));

    const summaryEvents = demoEvents.filter((e) => e.type === 'innings_summary');
    expect(summaryEvents.length).toBeGreaterThan(0);
    for (const ev of summaryEvents) {
      expect(ev.matchId).toBe('demo');
      expect(ev.cycleNumber).toBe(1);
      expect(ev.inningsNumber).toBe(1);
      expect(ev).not.toHaveProperty('processingToken');
      expect(ev).not.toHaveProperty('failureCode');
      expect(ev).not.toHaveProperty('leaseExpiresAt');
    }
    expect(otherEvents.filter((e) => e.type === 'innings_summary')).toHaveLength(0);

    // Subsequent ball delivery + reconnect replay remain complete & ordered
    const nextBall = await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, {
      outcomeOverride: DeliveryOutcome.FOUR,
    });
    expect(nextBall.ball.seq).toBe(finalSeq + 1);
    const replayWs = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=${finalSeq}`);
    const replayedBalls: number[] = [];
    await new Promise<void>((res, rej) => { replayWs.once('open', () => res()); replayWs.once('error', rej); });
    replayWs.on('message', (raw) => {
      const text = typeof raw === 'string' ? raw : Buffer.isBuffer(raw) ? raw.toString('utf8') : '';
      if (!text) return;
      const msg = JSON.parse(text) as { type: string; seq?: number };
      if (msg.type === 'ball' && msg.seq !== undefined) replayedBalls.push(msg.seq);
    });
    await new Promise((r) => setTimeout(r, 200));
    expect(replayedBalls).toEqual([finalSeq + 1]);

    const closeSocket = (ws: WebSocket) =>
      new Promise<void>((res) => {
        if (ws.readyState === WebSocket.CLOSED) { res(); return; }
        ws.once('close', () => res());
        ws.close();
      });
    await Promise.all([closeSocket(demoWs), closeSocket(otherWs), closeSocket(replayWs)]);
  });
});
