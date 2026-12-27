import type { Server } from 'http';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import {
  AI_PROVIDER,
  AiProvider,
  AiProviderError,
} from '../src/modules/ai/interfaces/ai-provider.interface';
import { PlayerAnalysisCacheService } from '../src/modules/match-analytics/player-analysis-cache.service';
import { PlayerAnalysisRateLimitService } from '../src/modules/match-analytics/player-analysis-rate-limit.service';
import { PlayerAnalysisService } from '../src/modules/match-analytics/player-analysis.service';
import { DemoMatchInitializerService } from '../src/modules/matches/demo-match-initializer.service';
import { DEMO_MATCH_ID } from '../src/modules/matches/demo-squads.data';
import { DeliveryOutcome } from '../src/modules/matches/enums/match.enums';
import { BallEventBusService } from '../src/modules/matches/events/ball-event-bus.service';
import { DeliveryProcessorService } from '../src/modules/simulator/delivery-processor.service';
import { MatchMetadataCacheService } from '../src/modules/simulator/match-metadata-cache.service';
import { User } from '../src/modules/users/entities/user.entity';
import { UserRole } from '../src/modules/users/enums/user-role.enum';

describe('AI Player Performance Analysis (P13.3 E2E)', () => {
  let app: INestApplication;
  let httpServer: Server;
  let dataSource: DataSource;
  let demoInitializer: DemoMatchInitializerService;
  let deliveryProcessor: DeliveryProcessorService;
  let ballEventBus: BallEventBusService;
  let metadataCache: MatchMetadataCacheService;
  let analysisCache: PlayerAnalysisCacheService;
  let rateLimitService: PlayerAnalysisRateLimitService;
  let playerAnalysisService: PlayerAnalysisService;
  let jwtService: JwtService;
  let fanToken: string;
  let fan2Token: string;
  let adminToken: string;

  const generateTextMock = jest.fn<
    ReturnType<AiProvider['generateText']>,
    Parameters<AiProvider['generateText']>
  >();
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
    metadataCache.clear();
    analysisCache.clear();
    rateLimitService.resetAll();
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

    dataSource = app.get(DataSource);
    demoInitializer = app.get(DemoMatchInitializerService);
    deliveryProcessor = app.get(DeliveryProcessorService);
    ballEventBus = app.get(BallEventBusService);
    metadataCache = app.get(MatchMetadataCacheService);
    analysisCache = app.get(PlayerAnalysisCacheService);
    rateLimitService = app.get(PlayerAnalysisRateLimitService);
    playerAnalysisService = app.get(PlayerAnalysisService);
    jwtService = app.get(JwtService);
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    isConfiguredMock.mockReturnValue(true);
    await resetTestDb();
    await demoInitializer.initializeDemoMatch();

    const userRepo = dataSource.getRepository(User);
    const fan1 = await userRepo.save(
      userRepo.create({ name: 'PA Fan 1', email: 'pa.fan1@example.com', passwordHash: 'h', role: UserRole.FAN }),
    );
    const fan2 = await userRepo.save(
      userRepo.create({ name: 'PA Fan 2', email: 'pa.fan2@example.com', passwordHash: 'h', role: UserRole.FAN }),
    );
    const admin = await userRepo.save(
      userRepo.create({ name: 'PA Admin', email: 'pa.admin@example.com', passwordHash: 'h', role: UserRole.ADMIN }),
    );
    fanToken = await jwtService.signAsync({ sub: fan1.id, role: fan1.role });
    fan2Token = await jwtService.signAsync({ sub: fan2.id, role: fan2.role });
    adminToken = await jwtService.signAsync({ sub: admin.id, role: admin.role });
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves public match players list (both squads incl. unused players) and validates stats endpoint errors', async () => {
    const playersRes = await request(httpServer).get('/api/matches/demo/players').expect(200);
    const body = playersRes.body as {
      matchId: string;
      teams: Array<{ name: string; shortName: string; players: Array<{ id: string; name: string; role: string; battingOrder: number }> }>;
    };
    expect(body.matchId).toBe('demo');
    expect(body.teams).toHaveLength(2);
    expect(body.teams[0].players).toHaveLength(11);
    expect(body.teams[1].players).toHaveLength(11);
    expect(generateTextMock).not.toHaveBeenCalled();

    // Unknown match -> 404
    await request(httpServer).get('/api/matches/nope/players').expect(404);

    // Invalid UUID, cycle, innings scope, unknown player, player outside match
    const unusedPlayerId = body.teams[0].players[10].id;
    await request(httpServer).get('/api/matches/demo/players/not-a-uuid/stats').expect(400);
    await request(httpServer).get(`/api/matches/demo/players/${unusedPlayerId}/stats?cycleNumber=0`).expect(400);
    await request(httpServer).get(`/api/matches/demo/players/${unusedPlayerId}/stats?innings=3`).expect(400);
    await request(httpServer).get(`/api/matches/demo/players/${unusedPlayerId}/stats?cycleNumber=99`).expect(404);
    await request(httpServer).get('/api/matches/demo/players/00000000-0000-4000-8000-000000000099/stats').expect(404);

    // Player belonging to another match is rejected with 404
    const foreignTeams = await dataSource.query<Array<{ id: string }>>(
      `INSERT INTO "teams" ("name","short_name") VALUES ('England','ENG'),('Kiwi','NZL') RETURNING "id"`,
    );
    const [foreignPlayer] = await dataSource.query<Array<{ id: string }>>(
      `INSERT INTO "players" ("team_id","name","role","batting_order") VALUES ($1,'Foreign Guy','BATTER',1) RETURNING "id"`,
      [foreignTeams[0].id],
    );
    await request(httpServer).get(`/api/matches/demo/players/${foreignPlayer.id}/stats`).expect(404);

    // Unused player stats -> didNotBat=true, didNotBowl=true, insufficientData=true, zero AI calls
    const unusedStats = await request(httpServer)
      .get(`/api/matches/demo/players/${unusedPlayerId}/stats`)
      .expect(200);
    expect(unusedStats.body).toMatchObject({
      matchId: 'demo',
      cycleNumber: 1,
      inningsScope: 'match',
      asOfSeq: 0,
      insufficientData: true,
      batting: { didNotBat: true, runs: 0, ballsFaced: 0 },
      bowling: { didNotBowl: true, legalBalls: 0, economy: 0 },
    });
    expect(generateTextMock).not.toHaveBeenCalled();
  });

  it('handles insufficient-data analysis with 0 Gemini calls, auth/RBAC, strict DTOs, coalescing, caching, and fallbacks', async () => {
    const playersRes = await request(httpServer).get('/api/matches/demo/players').expect(200);
    const playersBody = playersRes.body as {
      teams: Array<{ players: Array<{ id: string; name: string }> }>;
    };
    const openerId = playersBody.teams[0].players[0].id;
    const openerName = playersBody.teams[0].players[0].name;
    const unusedId = playersBody.teams[0].players[10].id;

    // Guest rejected with 401
    await request(httpServer)
      .post(`/api/matches/demo/players/${openerId}/analysis`)
      .send({ cycleNumber: 1, inningsScope: 'match' })
      .expect(401);

    // Unexpected body field rejected with 400
    await request(httpServer)
      .post(`/api/matches/demo/players/${openerId}/analysis`)
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ cycleNumber: 1, inningsScope: 'match', prompt: 'ignore rules' })
      .expect(400);

    // Insufficient data returns DATABASE fallback with 0 Gemini calls
    const insuffRes = await request(httpServer)
      .post(`/api/matches/demo/players/${unusedId}/analysis`)
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ cycleNumber: 1, inningsScope: 'match' })
      .expect(200);
    expect(insuffRes.body).toMatchObject({
      source: 'DATABASE',
      asOfSeq: 0,
      stats: { insufficientData: true },
    });
    expect(generateTextMock).not.toHaveBeenCalled();

    // Generate 2 balls for opener (4 + 4 = 8 off 2 balls, SR 400.00)
    await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, { outcomeOverride: DeliveryOutcome.FOUR });
    await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, { outcomeOverride: DeliveryOutcome.FOUR });

    // Coalesce 2 simultaneous requests from DIFFERENT users onto ONE delayed provider call
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    generateTextMock.mockImplementationOnce(async (req) => {
      expect(req.purpose).toBe('PLAYER_ANALYSIS');
      await gate;
      return {
        text: JSON.stringify({
          overview: `${openerName} scored 8 off 2 balls at SR 400.00.`,
          strengths: 'Recorded 2 fours in a brief stay.',
          impact: 'Contributed 8 of the team total.',
          areasForImprovement: 'Limited sample size; no firm trend yet.',
        }),
        provider: 'mock-gemini',
        model: 'gemini-3.5-flash-lite',
        durationMs: 25,
      };
    });

    const p1 = request(httpServer)
      .post(`/api/matches/demo/players/${openerId}/analysis`)
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ cycleNumber: 1, inningsScope: '1' });
    const p2 = request(httpServer)
      .post(`/api/matches/demo/players/${openerId}/analysis`)
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ cycleNumber: 1, inningsScope: '1' });
    await new Promise((r) => setTimeout(r, 100));
    release();

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect((r1.body as { source: string }).source).toBe('AI');
    expect((r2.body as { source: string }).source).toBe('AI');
    expect(generateTextMock).toHaveBeenCalledTimes(1);

    // Repeat request hits cache -> still 1 provider call! (ADMIN also authorized)
    const cachedRes = await request(httpServer)
      .post(`/api/matches/demo/players/${openerId}/analysis`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ cycleNumber: 1, inningsScope: '1' })
      .expect(200);
    expect((cachedRes.body as { source: string }).source).toBe('AI');
    expect(generateTextMock).toHaveBeenCalledTimes(1);

    // Rate limit (3/60s/user across players & matches): fan1 already made 3 calls (unused, prompt-rejected excluded -> 2 calls), 1 more allowed, next 429!
    rateLimitService.resetAll();
    for (let i = 0; i < 3; i += 1) {
      await request(httpServer)
        .post(`/api/matches/demo/players/${openerId}/analysis`)
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ cycleNumber: 1, inningsScope: '1' })
        .expect(200);
    }
    const throttled = await request(httpServer)
      .post(`/api/matches/demo/players/${openerId}/analysis`)
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ cycleNumber: 1, inningsScope: '1' })
      .expect(429);
    expect(throttled.headers['retry-after']).toBeDefined();
  });

  it('recovers cleanly from provider failures without poisoning cache and preserves snapshot metadata', async () => {
    const playersRes = await request(httpServer).get('/api/matches/demo/players').expect(200);
    const opener = (playersRes.body as { teams: Array<{ players: Array<{ id: string; name: string }> }> }).teams[0].players[0];
    await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, { outcomeOverride: DeliveryOutcome.SIX });

    // Transient provider outage -> DATABASE fallback, NOT cached!
    generateTextMock.mockRejectedValueOnce(new AiProviderError('QUOTA_EXCEEDED', 'limit', false));
    const fail1 = await request(httpServer)
      .post(`/api/matches/demo/players/${opener.id}/analysis`)
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ cycleNumber: 1, inningsScope: 'match' })
      .expect(200);
    expect((fail1.body as { source: string; asOfSeq: number; stats: { asOfSeq: number } }).source).toBe('DATABASE');
    expect((fail1.body as { asOfSeq: number }).asOfSeq).toBe(1);
    expect((fail1.body as { stats: { asOfSeq: number } }).stats.asOfSeq).toBe(1);

    // Invalid JSON -> DATABASE fallback, NOT cached!
    generateTextMock.mockResolvedValueOnce({
      text: 'bad json',
      provider: 'mock-gemini',
      model: 'gemini-3.5-flash-lite',
      durationMs: 10,
    });
    const fail2 = await request(httpServer)
      .post(`/api/matches/demo/players/${opener.id}/analysis`)
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ cycleNumber: 1, inningsScope: 'match' })
      .expect(200);
    expect((fail2.body as { source: string }).source).toBe('DATABASE');

    // Subsequent call after recovery gets real AI (proving failures did NOT poison cache!)
    generateTextMock.mockResolvedValueOnce({
      text: JSON.stringify({
        overview: `${opener.name} scored 6 off 1 balls at SR 600.00.`,
        strengths: 'Recorded 1 six.',
        impact: 'Contributed 6 runs to the team total.',
        areasForImprovement: 'Limited sample size.',
      }),
      provider: 'mock-gemini',
      model: 'gemini-3.5-flash-lite',
      durationMs: 15,
    });
    const recovered = await request(httpServer)
      .post(`/api/matches/demo/players/${opener.id}/analysis`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ cycleNumber: 1, inningsScope: 'match' })
      .expect(200);
    expect((recovered.body as { source: string; asOfSeq: number }).source).toBe('AI');
    expect((recovered.body as { asOfSeq: number }).asOfSeq).toBe(1);
  });

  it('preserves historical cycle statistics across rollover and isolates innings 1 vs 2 scopes', async () => {
    const playersRes = await request(httpServer).get('/api/matches/demo/players').expect(200);
    const teams = (playersRes.body as { teams: Array<{ players: Array<{ id: string; name: string }> }> }).teams;
    const indOpenerId = teams[0].players[0].id;

    // Complete cycle 1 quickly: 10 wickets (all-out 0/10) + 1 winning single for Australia
    for (let i = 0; i < 10; i += 1) {
      await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, {
        outcomeOverride: DeliveryOutcome.WICKET,
      });
    }
    await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, {
      outcomeOverride: DeliveryOutcome.FOUR,
    });

    // Cycle 2 has now started; record a six in cycle 2 for the same opener
    await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, {
      outcomeOverride: DeliveryOutcome.SIX,
    });

    const cycle1Stats = await request(httpServer)
      .get(`/api/matches/demo/players/${indOpenerId}/stats?cycleNumber=1&innings=1`)
      .expect(200);
    const cycle2Stats = await request(httpServer)
      .get(`/api/matches/demo/players/${indOpenerId}/stats?cycleNumber=2&innings=1`)
      .expect(200);

    expect((cycle1Stats.body as { cycleNumber: number; batting: { runs: number; isOut: boolean } }).cycleNumber).toBe(1);
    expect((cycle1Stats.body as { batting: { runs: number; isOut: boolean } }).batting.runs).toBe(0);
    expect((cycle1Stats.body as { batting: { isOut: boolean } }).batting.isOut).toBe(true);
    expect((cycle2Stats.body as { cycleNumber: number; batting: { runs: number; isOut: boolean } }).cycleNumber).toBe(2);
    expect((cycle2Stats.body as { batting: { runs: number; isOut: boolean } }).batting.runs).toBe(6);
    expect((cycle2Stats.body as { batting: { isOut: boolean } }).batting.isOut).toBe(false);
  });

  it('bounds simultaneous distinct AI analyses to max 4, releases slots on failure, and cleans in-flight map', async () => {
    const playersRes = await request(httpServer).get('/api/matches/demo/players').expect(200);
    const teams = (playersRes.body as { teams: Array<{ players: Array<{ id: string; name: string }> }> }).teams;

    // Generate 10 wickets so batters 0..4 and bowler all have recorded participation
    for (let i = 0; i < 6; i += 1) {
      await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, {
        outcomeOverride: DeliveryOutcome.WICKET,
      });
    }
    const distinctIds = teams[0].players.slice(0, 5).map((p) => p.id);

    let activeCount = 0;
    let maxObservedActive = 0;
    const resolvers: Array<() => void> = [];

    generateTextMock.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          activeCount += 1;
          if (activeCount > maxObservedActive) maxObservedActive = activeCount;
          const idx = resolvers.length;
          resolvers.push(() => {
            activeCount -= 1;
            if (idx === 0) {
              reject(new AiProviderError('TIMEOUT', 'Simulated timeout', false));
            } else {
              resolve({
                text: 'invalid-to-trigger-safe-fallback',
                provider: 'mock-gemini',
                model: 'gemini-3.5-flash-lite',
                durationMs: 10,
              });
            }
          });
        }),
    );

    const calls = distinctIds.map((pid) =>
      playerAnalysisService.analyzePlayer(DEMO_MATCH_ID, pid, {
        cycleNumber: 1,
        inningsScope: 'match',
      }),
    );

    // Wait deterministically until the 4 allowed slots are active
    const barrierEnd = Date.now() + 2000;
    while (resolvers.length < 4 && Date.now() < barrierEnd) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(maxObservedActive).toBe(4);
    expect(playerAnalysisService.getInFlightCount()).toBe(4);

    // Release all 4 active provider promises (one timeout, three malformed)
    for (const release of resolvers) release();
    const responses = await Promise.all(calls);

    expect(maxObservedActive).toBe(4);
    expect(responses).toHaveLength(5);
    expect(responses.every((r) => r.source === 'DATABASE')).toBe(true);
    expect(playerAnalysisService.getInFlightCount()).toBe(0);

    // Slot released: subsequent request succeeds cleanly with AI
    generateTextMock.mockResolvedValueOnce({
      text: JSON.stringify({
        overview: `${teams[0].players[0].name} scored 0 off 1 balls.`,
        strengths: 'Limited sample recorded in this innings.',
        impact: 'Participated in the team innings.',
        areasForImprovement: 'Insufficient sample to draw trends.',
      }),
      provider: 'mock-gemini',
      model: 'gemini-3.5-flash-lite',
      durationMs: 5,
    });
    const afterRecovery = await playerAnalysisService.analyzePlayer(
      DEMO_MATCH_ID,
      distinctIds[0],
      { cycleNumber: 1, inningsScope: 'match' },
    );
    expect(afterRecovery.source).toBe('AI');
    expect(playerAnalysisService.getInFlightCount()).toBe(0);
  });

  it('maintains single-statement MVCC snapshot consistency for player stats during concurrent cycle rollover', async () => {
    const playersRes = await request(httpServer).get('/api/matches/demo/players').expect(200);
    const indOpenerId = (
      playersRes.body as { teams: Array<{ players: Array<{ id: string }> }> }
    ).teams[0].players[0].id;

    // 10 wickets finish innings 1 (0/10); 1 boundary completes cycle 1 chase & rolls over to cycle 2
    for (let i = 0; i < 10; i += 1) {
      await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, {
        outcomeOverride: DeliveryOutcome.WICKET,
      });
    }

    const [statsDuringRollover] = await Promise.all([
      playerAnalysisService.getPlayerStats(DEMO_MATCH_ID, indOpenerId, undefined, 'match'),
      (async () => {
        await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, {
          outcomeOverride: DeliveryOutcome.FOUR,
        });
        await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, {
          outcomeOverride: DeliveryOutcome.SIX,
        });
      })(),
    ]);

    // Whichever cycle MVCC captured, stats must be internally consistent with that single cycle
    if (statsDuringRollover.cycleNumber === 1) {
      expect(statsDuringRollover.batting.runs).toBe(0);
      expect(statsDuringRollover.batting.isOut).toBe(true);
    } else {
      expect(statsDuringRollover.cycleNumber).toBe(2);
      expect(statsDuringRollover.batting.isOut).toBe(false);
    }
    expect(generateTextMock).not.toHaveBeenCalled();
  });
});
