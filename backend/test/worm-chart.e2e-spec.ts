import type { Server } from 'http';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AI_PROVIDER, AiProvider } from '../src/modules/ai/interfaces/ai-provider.interface';
import { WormChartResponseDto } from '../src/modules/match-analytics/dto/worm-chart.dto';
import { WormChartService } from '../src/modules/match-analytics/worm-chart.service';
import { DemoMatchInitializerService } from '../src/modules/matches/demo-match-initializer.service';
import { DEMO_MATCH_ID } from '../src/modules/matches/demo-squads.data';
import { DeliveryOutcome, InningsStatus } from '../src/modules/matches/enums/match.enums';
import { BallEventBusService } from '../src/modules/matches/events/ball-event-bus.service';
import { DeliveryProcessorService } from '../src/modules/simulator/delivery-processor.service';
import { MatchMetadataCacheService } from '../src/modules/simulator/match-metadata-cache.service';

describe('Worm Chart API (P13.4 E2E)', () => {
  let app: INestApplication;
  let httpServer: Server;
  let dataSource: DataSource;
  let demoInitializer: DemoMatchInitializerService;
  let deliveryProcessor: DeliveryProcessorService;
  let ballEventBus: BallEventBusService;
  let metadataCache: MatchMetadataCacheService;
  let wormChartService: WormChartService;

  const generateTextMock = jest.fn<
    ReturnType<AiProvider['generateText']>,
    Parameters<AiProvider['generateText']>
  >();
  const mockAiProvider: AiProvider = {
    providerName: 'mock-gemini',
    isConfigured: () => true,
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
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.SIMULATOR_ENABLED = 'false';
    process.env.DEMO_INIT_ENABLED = 'false';
    process.env.AI_COMMENTARY_ENABLED = 'false';
    process.env.AI_INNINGS_SUMMARY_ENABLED = 'false';
    process.env.THROTTLE_LIMIT = '1000';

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
    wormChartService = app.get(WormChartService);
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await resetTestDb();
    await demoInitializer.initializeDemoMatch();
  });

  afterAll(async () => {
    await app.close();
  });

  it('validates cycle query parameters strictly (400/404) and handles empty valid cycle with zero AI calls', async () => {
    // Unknown match -> 404
    await request(httpServer).get('/api/matches/unknown-match/worm').expect(404);
    // Unknown cycle -> 404
    await request(httpServer).get('/api/matches/demo/worm?cycleNumber=99').expect(404);

    // Invalid cycles -> 400
    for (const query of ['0', '-1', '1.5', 'abc', '1&cycleNumber=2']) {
      await request(httpServer).get(`/api/matches/demo/worm?cycleNumber=${query}`).expect(400);
    }

    // Empty valid cycle 1 -> asOfSeq=0, innings 1 IN_PROGRESS with origin only, innings 2 omitted
    const res = await request(httpServer).get('/api/matches/demo/worm').expect(200);
    const body = res.body as WormChartResponseDto;
    expect(body.matchId).toBe('demo');
    expect(body.cycleNumber).toBe(1);
    expect(body.maxOvers).toBe(20);
    expect(body.asOfSeq).toBe(0);
    expect(body.innings).toHaveLength(1);
    expect(body.innings[0]).toMatchObject({
      inningsNumber: 1,
      battingTeamShortName: 'IND',
      status: InningsStatus.IN_PROGRESS,
      score: 0,
      wickets: 0,
      legalBalls: 0,
      overs: '0.0',
    });
    expect(body.innings[0].points).toHaveLength(1);
    expect(body.innings[0].points[0].seq).toBeNull();
    expect(generateTextMock).not.toHaveBeenCalled();
  });

  it('serves accurate live/completed innings, illegal deliveries, wicket markers, historical cycle isolation, and match isolation', async () => {
    // Second match for isolation
    const teams = await dataSource.query<Array<{ id: string }>>('SELECT id FROM "teams" ORDER BY short_name ASC');
    await dataSource.query(
      `INSERT INTO "matches" ("id","team_a_id","team_b_id","format","status","current_cycle","current_innings_number","last_seq","max_overs")
       VALUES ('other-match',$1,$2,'T20','LIVE',1,1,0,20)`,
      [teams[0].id, teams[1].id],
    );
    await dataSource.query(
      `INSERT INTO "innings" ("match_id","cycle_number","innings_number","batting_team_id","bowling_team_id","status")
       VALUES ('other-match',1,1,$1,$2,'IN_PROGRESS')`,
      [teams[0].id, teams[1].id],
    );

    // Cycle 1: wide, four, then 10 wickets (all-out 5/10 in 1.5 overs)
    await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, { outcomeOverride: DeliveryOutcome.WIDE });
    await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, { outcomeOverride: DeliveryOutcome.FOUR });
    for (let i = 0; i < 10; i += 1) {
      await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, { outcomeOverride: DeliveryOutcome.WICKET });
    }

    // Live second innings (target 6): one double -> 2/0 in 0.1
    await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, { outcomeOverride: DeliveryOutcome.DOUBLE });
    const liveInn2 = (await request(httpServer).get('/api/matches/demo/worm').expect(200))
      .body as WormChartResponseDto;
    expect(liveInn2.cycleNumber).toBe(1);
    expect(liveInn2.innings).toHaveLength(2);
    expect(liveInn2.innings[0]).toMatchObject({
      inningsNumber: 1,
      status: InningsStatus.COMPLETED,
      score: 5,
      wickets: 10,
      legalBalls: 11,
      overs: '1.5',
    });
    expect(liveInn2.innings[1]).toMatchObject({
      inningsNumber: 2,
      status: InningsStatus.IN_PROGRESS,
      targetRuns: 6,
      score: 2,
      wickets: 0,
      legalBalls: 1,
      overs: '0.1',
    });

    // Verify illegal delivery coordinate & wicket markers in innings 1
    const inn1Points = liveInn2.innings[0].points;
    expect(inn1Points[0].seq).toBeNull();
    expect(inn1Points[1]).toMatchObject({ legalBalls: 0, runs: 1, isLegal: false, outcome: DeliveryOutcome.WIDE });
    expect(inn1Points[2]).toMatchObject({ legalBalls: 1, runs: 5, isLegal: true, outcome: DeliveryOutcome.FOUR });
    const wicketPoints = inn1Points.filter((p) => p.isWicket);
    expect(wicketPoints).toHaveLength(10);
    expect(wicketPoints[9].wickets).toBe(10);
    expect(wicketPoints[9].batterName).toBeTruthy();
    expect(wicketPoints[9].bowlerName).toBeTruthy();

    // Complete cycle 1 chase with a SIX -> rolls over into cycle 2 automatically
    await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, { outcomeOverride: DeliveryOutcome.SIX });
    await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, { outcomeOverride: DeliveryOutcome.SINGLE });

    // Cycle 1 historical remains completely unchanged (with completed innings 2 at 8/0)
    const hist1 = (await request(httpServer).get('/api/matches/demo/worm?cycleNumber=1').expect(200))
      .body as WormChartResponseDto;
    expect(hist1.cycleNumber).toBe(1);
    expect(hist1.innings).toHaveLength(2);
    expect(hist1.innings[1]).toMatchObject({ status: InningsStatus.COMPLETED, score: 8, legalBalls: 2, overs: '0.2' });

    // Default now serves cycle 2 with 1 single
    const cur2 = (await request(httpServer).get('/api/matches/demo/worm').expect(200))
      .body as WormChartResponseDto;
    expect(cur2.cycleNumber).toBe(2);
    expect(cur2.innings).toHaveLength(1);
    expect(cur2.innings[0]).toMatchObject({ score: 1, legalBalls: 1, overs: '0.1' });

    // Other match has zero demo deliveries leaked
    const other = (await request(httpServer).get('/api/matches/other-match/worm').expect(200))
      .body as WormChartResponseDto;
    expect(other.asOfSeq).toBe(0);
    expect(other.innings[0].points).toHaveLength(1);
    expect(generateTextMock).not.toHaveBeenCalled();
  });

  it('maintains consistent read-only REPEATABLE READ snapshot under concurrent delivery insertion', async () => {
    await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, { outcomeOverride: DeliveryOutcome.FOUR });
    await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, { outcomeOverride: DeliveryOutcome.SINGLE });

    const [chart, ...deliveries] = await Promise.all([
      wormChartService.getWormChart(DEMO_MATCH_ID),
      deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, { outcomeOverride: DeliveryOutcome.SIX }),
      deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, { outcomeOverride: DeliveryOutcome.DOUBLE }),
    ]);

    // Innings metadata score/legalBalls/wickets MUST match the last point in that exact snapshot!
    expect(deliveries).toHaveLength(2);
    const inn = chart.innings[0];
    const lastPoint = inn.points[inn.points.length - 1];
    expect(inn.score).toBe(lastPoint.runs);
    expect(inn.wickets).toBe(lastPoint.wickets);
    expect(inn.legalBalls).toBe(lastPoint.legalBalls);
    expect(chart.asOfSeq).toBe(lastPoint.seq ?? 0);
    expect(generateTextMock).not.toHaveBeenCalled();
  });

  it('never mixes cycles when match-cycle rollover commits concurrently with snapshot retrieval', async () => {
    // 10 wickets complete innings 1 (0/10); 1 ball left before chase completes & rolls over to cycle 2
    for (let i = 0; i < 10; i += 1) {
      await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, {
        outcomeOverride: DeliveryOutcome.WICKET,
      });
    }

    const [chartDuringRollover] = await Promise.all([
      wormChartService.getWormChart(DEMO_MATCH_ID),
      (async () => {
        await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, {
          outcomeOverride: DeliveryOutcome.FOUR,
        });
        await deliveryProcessor.processNextDelivery(DEMO_MATCH_ID, {
          outcomeOverride: DeliveryOutcome.SIX,
        });
      })(),
    ]);

    // Whichever cycle was resolved once, ALL returned points & innings match that single cycle!
    expect(chartDuringRollover.cycleNumber).toBeGreaterThanOrEqual(1);
    for (const inn of chartDuringRollover.innings) {
      const last = inn.points[inn.points.length - 1];
      expect(inn.score).toBe(last.runs);
      expect(inn.wickets).toBe(last.wickets);
      expect(inn.legalBalls).toBe(last.legalBalls);
    }

    // Explicit historical cycle 1 stays strictly pinned to cycle 1 (completed 0/10 + 4/0)
    const pinned1 = await wormChartService.getWormChart(DEMO_MATCH_ID, 1);
    expect(pinned1.cycleNumber).toBe(1);
    expect(pinned1.innings).toHaveLength(2);
    expect(pinned1.innings[0]).toMatchObject({ score: 0, wickets: 10, status: InningsStatus.COMPLETED });
    expect(pinned1.innings[1]).toMatchObject({ score: 4, wickets: 0, status: InningsStatus.COMPLETED });
    expect(generateTextMock).not.toHaveBeenCalled();
  });
});
