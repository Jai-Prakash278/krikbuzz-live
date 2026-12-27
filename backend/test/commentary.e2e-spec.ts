import * as crypto from 'crypto';
import * as path from 'path';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as dotenv from 'dotenv';
import { Server } from 'http';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { WebSocket } from 'ws';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AiQuotaService } from '../src/modules/ai/ai-quota.service';
import {
  AI_PROVIDER,
  AiProvider,
  AiProviderError,
  GenerateTextRequest,
  GenerateTextResponse,
} from '../src/modules/ai/interfaces/ai-provider.interface';
import { CommentaryWorkerService } from '../src/modules/commentary/commentary-worker.service';
import { DemoMatchInitializerService } from '../src/modules/matches/demo-match-initializer.service';
import { BallsListResponseDto } from '../src/modules/matches/dto/ball-response.dto';
import {
  Ball,
  CommentarySource,
  CommentaryStatus,
} from '../src/modules/matches/entities/ball.entity';
import { DeliveryOutcome } from '../src/modules/matches/enums/match.enums';
import { BallEventBusService } from '../src/modules/matches/events/ball-event-bus.service';
import { DeliveryProcessorService } from '../src/modules/simulator/delivery-processor.service';

interface WsEvent {
  type: string;
  matchId?: string;
  seq?: number;
  commentary?: string;
  source?: string;
}

class MockAiProvider implements AiProvider {
  readonly providerName = 'gemini-mock';
  handler: (req: GenerateTextRequest) => Promise<GenerateTextResponse> = (req) => {
    const payload = JSON.parse(req.userContent) as {
      deliveries: Array<{ seq: number; scoreAfter: number; wicketsAfter: number }>;
    };
    return Promise.resolve({
      text: JSON.stringify({
        commentaries: payload.deliveries.map((d) => ({
          seq: d.seq,
          text: `AI line for seq ${d.seq}. Score is ${d.scoreAfter}/${d.wicketsAfter}.`,
        })),
      }),
      provider: this.providerName,
      model: 'mock-flash-lite',
      durationMs: 12,
    });
  };

  isConfigured(): boolean {
    return true;
  }

  generateText(req: GenerateTextRequest): Promise<GenerateTextResponse> {
    return this.handler(req);
  }
}

describe('Commentary Worker & Shared AI Quota (live PostgreSQL E2E — mocked AI)', () => {
  let app: INestApplication<Server>;
  let dataSource: DataSource;
  let demoInitializer: DemoMatchInitializerService;
  let deliveryProcessor: DeliveryProcessorService;
  let commentaryWorker: CommentaryWorkerService;
  let quotaService: AiQuotaService;
  let eventBus: BallEventBusService;
  let mockAi: MockAiProvider;
  let baseWsUrl: string;

  async function resetDb(): Promise<void> {
    const dbCheck = await dataSource.query<Array<{ db: string }>>(
      'SELECT current_database() AS db',
    );
    if (dbCheck[0]?.db !== 'krikbuzz_live_test') {
      throw new Error(`Safety abort: expected krikbuzz_live_test, got ${dbCheck[0]?.db}`);
    }
    await dataSource.query('DELETE FROM "ai_quota_usage"');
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
    quotaService.resetMemoryStateForTests();
  }

  beforeAll(async () => {
    dotenv.config({ path: path.resolve(__dirname, '../.env') });

    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
    process.env.SIMULATOR_ENABLED = 'false';
    process.env.DEMO_INIT_ENABLED = 'false';
    process.env.AI_COMMENTARY_ENABLED = 'false';

    mockAi = new MockAiProvider();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AI_PROVIDER)
      .useValue(mockAi)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.listen(0);

    const address = app.getHttpServer().address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected TCP port');
    }
    baseWsUrl = `ws://127.0.0.1:${address.port}`;

    dataSource = app.get(DataSource);
    demoInitializer = app.get(DemoMatchInitializerService);
    deliveryProcessor = app.get(DeliveryProcessorService);
    commentaryWorker = app.get(CommentaryWorkerService);
    quotaService = app.get(AiQuotaService);
    eventBus = app.get(BallEventBusService);
  });

  beforeEach(async () => {
    await resetDb();
    await demoInitializer.initializeDemoMatch();
  });

  afterAll(async () => {
    await resetDb();
    await app.close();
  });

  it('attaches immediate deterministic TEMPLATE commentary to committed balls and skips worker when zero viewers are connected', async () => {
    const res = await deliveryProcessor.processNextDelivery('demo', {
      outcomeOverride: DeliveryOutcome.FOUR,
    });

    expect(res.ball.commentarySource).toBe(CommentarySource.TEMPLATE);
    expect(res.ball.commentaryStatus).toBe(CommentaryStatus.PENDING);
    expect(res.ball.commentary).toContain('four runs');

    const skipped = await commentaryWorker.processBatch('demo', {
      requireViewers: true,
      forceFlush: true,
    });
    expect(skipped.skippedReason).toBe('NO_VIEWERS');
  });

  it('generates batched AI commentary, persists it, broadcasts commentary WS events, and serves GET /api/matches/demo/commentary', async () => {
    await deliveryProcessor.processNextDelivery('demo', {
      outcomeOverride: DeliveryOutcome.SINGLE,
    });
    await deliveryProcessor.processNextDelivery('demo', {
      outcomeOverride: DeliveryOutcome.FOUR,
    });

    const commentaryEvents: WsEvent[] = [];
    const ws = new WebSocket(`${baseWsUrl}/ws?matchId=demo&since=2`);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    ws.on('message', (data) => {
      const raw =
        typeof data === 'string'
          ? data
          : Buffer.isBuffer(data)
            ? data.toString('utf8')
            : '';
      if (!raw) return;
      const parsed = JSON.parse(raw) as WsEvent;
      if (parsed.type === 'commentary') {
        commentaryEvents.push(parsed);
      }
    });

    try {
      const run = await commentaryWorker.processBatch('demo', {
        requireViewers: true,
        forceFlush: true,
      });
      expect(run.processed).toBe(2);
      expect(run.generated).toBe(2);
      expect(run.fallback).toBe(0);

      await new Promise((r) => setTimeout(r, 150));

      expect(commentaryEvents).toHaveLength(2);
      expect(commentaryEvents[0]).toMatchObject({
        type: 'commentary',
        matchId: 'demo',
        seq: 1,
        source: 'AI',
      });
      expect(commentaryEvents[1].commentary).toContain('AI line for seq 2');

      const ballsRes = await request(app.getHttpServer())
        .get('/api/matches/demo/balls?since=0')
        .expect(200);
      const ballsBody = ballsRes.body as BallsListResponseDto;
      expect(ballsBody.balls[0].commentarySource).toBe(CommentarySource.AI);
      expect(ballsBody.balls[0].commentaryStatus).toBe(CommentaryStatus.GENERATED);

      const recoveryRes = await request(app.getHttpServer())
        .get('/api/matches/demo/commentary?since=0&limit=10')
        .expect(200);
      expect((recoveryRes.body as { commentary: Array<{ seq: number }> }).commentary).toHaveLength(
        2,
      );
    } finally {
      ws.close();
    }
  });

  it('preserves TEMPLATE fallback commentary when provider quota is exhausted', async () => {
    await deliveryProcessor.processNextDelivery('demo', {
      outcomeOverride: DeliveryOutcome.SIX,
    });

    mockAi.handler = () =>
      Promise.reject(new AiProviderError('QUOTA_EXCEEDED', 'quota hit', false));

    const run = await commentaryWorker.processBatch('demo', {
      requireViewers: false,
      forceFlush: true,
    });
    expect(run.generated).toBe(0);
    expect(run.fallback).toBe(1);

    const ball = await dataSource.getRepository(Ball).findOneByOrFail({
      matchId: 'demo',
      seq: 1,
    });
    expect(ball.commentarySource).toBe(CommentarySource.TEMPLATE);
    expect(ball.commentaryStatus).toBe(CommentaryStatus.FALLBACK);
    expect(ball.commentary).toContain('six runs');
  });

  it('persists atomic quota usage across concurrent reservations in PostgreSQL', async () => {
    const results = await Promise.all([
      quotaService.tryReserve('MATCH_QA'),
      quotaService.tryReserve('MATCH_QA'),
      quotaService.tryReserve('CHAT_MODERATION'),
    ]);
    expect(results.every((r) => r.allowed)).toBe(true);

    const snapshot = await quotaService.getUsageSnapshot();
    expect(snapshot.MATCH_QA).toBe(2);
    expect(snapshot.CHAT_MODERATION).toBe(1);
    expect(snapshot.TOTAL).toBe(3);
  });
});
