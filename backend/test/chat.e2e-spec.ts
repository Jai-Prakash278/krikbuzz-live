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
import {
  AI_PROVIDER,
  AiProvider,
  AiProviderError,
  GenerateTextRequest,
  GenerateTextResponse,
} from '../src/modules/ai/interfaces/ai-provider.interface';
import { ChatRateLimitService } from '../src/modules/chat/chat-rate-limit.service';
import {
  ChatHistoryResponseDto,
  ChatMessageResponseDto,
} from '../src/modules/chat/dto/chat-response.dto';
import { ChatMessage } from '../src/modules/chat/entities/chat-message.entity';
import { DemoMatchInitializerService } from '../src/modules/matches/demo-match-initializer.service';
import { Match } from '../src/modules/matches/entities/match.entity';
import { BallEventBusService } from '../src/modules/matches/events/ball-event-bus.service';

interface WsMsg {
  type: string;
  matchId?: string;
  seq?: number;
  message?: ChatMessageResponseDto;
}

class MockAiProvider implements AiProvider {
  readonly providerName = 'gemini-mock';
  handler: (req: GenerateTextRequest) => Promise<GenerateTextResponse> = () =>
    Promise.resolve({
      text: '{"allowed":true,"category":"SAFE"}',
      provider: this.providerName,
      model: 'mock-flash',
      durationMs: 5,
    });

  isConfigured(): boolean {
    return true;
  }

  generateText(req: GenerateTextRequest): Promise<GenerateTextResponse> {
    return this.handler(req);
  }
}

describe('Fan Chat & AI Moderation (live PostgreSQL E2E — mocked AI provider)', () => {
  let app: INestApplication<Server>;
  let dataSource: DataSource;
  let demoInitializer: DemoMatchInitializerService;
  let rateLimiter: ChatRateLimitService;
  let eventBus: BallEventBusService;
  let mockAi: MockAiProvider;
  let baseWsUrl: string;
  let fan1Token: string;
  let fan2Token: string;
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
    rateLimiter.resetAll();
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
      throw new Error('Expected TCP port address');
    }
    baseWsUrl = `ws://127.0.0.1:${address.port}`;

    dataSource = app.get(DataSource);
    demoInitializer = app.get(DemoMatchInitializerService);
    rateLimiter = app.get(ChatRateLimitService);
    eventBus = app.get(BallEventBusService);
  });

  beforeEach(async () => {
    await resetDb();
    await demoInitializer.initializeDemoMatch();
    mockAi.handler = () =>
      Promise.resolve({
        text: '{"allowed":true,"category":"SAFE"}',
        provider: 'gemini-mock',
        model: 'mock-flash',
        durationMs: 5,
      });

    const s1 = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Alice Fan', email: 'chat-alice@example.com', password: 'Password123!' })
      .expect(201);
    fan1Token = (s1.body as { token: string }).token;

    const s2 = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Bob Fan', email: 'chat-bob@example.com', password: 'Password123!' })
      .expect(201);
    fan2Token = (s2.body as { token: string }).token;

    await seedAdmin(dataSource, {
      name: 'Chat Admin',
      email: 'chat-admin@example.com',
      password: 'AdminPassword123!',
      bcryptRounds: 4,
    });
    const adm = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'chat-admin@example.com', password: 'AdminPassword123!' })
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

  it('validates auth, DTO, unknown match, persists approved FAN & ADMIN messages, and broadcasts via WS', async () => {
    const ws = new WebSocket(`${baseWsUrl}/ws?matchId=demo&since=0`);
    const wsMsgs: WsMsg[] = [];
    await new Promise<void>((res, rej) => {
      ws.once('open', () => res());
      ws.once('error', rej);
    });
    ws.on('message', (raw: Buffer | string) => {
      wsMsgs.push(JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8')) as WsMsg);
    });

    try {
      // Guest 401, unknown match 404, invalid DTOs 400
      await request(app.getHttpServer())
        .post('/api/matches/demo/chat')
        .send({ text: 'Hello' })
        .expect(401);
      await request(app.getHttpServer())
        .post('/api/matches/unknown/chat')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ text: 'Hello' })
        .expect(404);
      await request(app.getHttpServer())
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ text: '   ' })
        .expect(400);
      await request(app.getHttpServer())
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ text: 'x'.repeat(501) })
        .expect(400);
      await request(app.getHttpServer())
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ text: 'Hi', extra: true })
        .expect(400);

      // Empty public chat history
      const empty = await request(app.getHttpServer())
        .get('/api/matches/demo/chat')
        .expect(200);
      expect(empty.body).toStrictEqual({ matchId: 'demo', messages: [], nextCursor: null });

      // Approved FAN message -> 201 + persisted + WS broadcast
      const fanMsgRes = await request(app.getHttpServer())
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ text: '  What a brilliant six!  ' })
        .expect(201);
      const fanMsg = fanMsgRes.body as ChatMessageResponseDto;
      expect(fanMsg.text).toBe('What a brilliant six!');
      expect(fanMsg.matchId).toBe('demo');
      expect(fanMsg.cycleNumber).toBe(1);
      expect(fanMsg.user.name).toBe('Alice Fan');
      expect(JSON.stringify(fanMsg)).not.toContain('chat-alice@example.com');

      // Approved ADMIN message -> 201
      await request(app.getHttpServer())
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'Great match today!' })
        .expect(201);

      await new Promise((r) => setTimeout(r, 100));
      const chatEvents = wsMsgs.filter((m) => m.type === 'chat');
      expect(chatEvents).toHaveLength(2);
      expect(chatEvents[0].message?.id).toBe(fanMsg.id);
      expect(chatEvents[0].seq).toBeUndefined();

      // Advance match cycle -> historical chat messages must persist!
      await dataSource.getRepository(Match).update({ id: 'demo' }, { currentCycle: 2 });
      const page1 = await request(app.getHttpServer())
        .get('/api/matches/demo/chat?limit=1')
        .expect(200);
      const p1 = page1.body as ChatHistoryResponseDto;
      expect(p1.messages).toHaveLength(1);
      expect(p1.messages[0].text).toBe('Great match today!');
      expect(p1.nextCursor).toBeTruthy();

      const page2 = await request(app.getHttpServer())
        .get(`/api/matches/demo/chat?limit=1&cursor=${encodeURIComponent(p1.nextCursor!)}`)
        .expect(200);
      const p2 = page2.body as ChatHistoryResponseDto;
      expect(p2.messages).toHaveLength(1);
      expect(p2.messages[0].text).toBe('What a brilliant six!');
      expect(p2.nextCursor).toBeNull();
    } finally {
      ws.close();
    }
  });

  it('rejects abusive messages with 422 and AI failures with 503 without persisting or broadcasting', async () => {
    const ws = new WebSocket(`${baseWsUrl}/ws?matchId=demo&since=0`);
    const chatEvents: WsMsg[] = [];
    await new Promise<void>((res, rej) => {
      ws.once('open', () => res());
      ws.once('error', rej);
    });
    ws.on('message', (raw: Buffer | string) => {
      const msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8')) as WsMsg;
      if (msg.type === 'chat') chatEvents.push(msg);
    });

    try {
      // Abusive -> 422
      mockAi.handler = () =>
        Promise.resolve({
          text: '{"allowed":false,"category":"HARASSMENT"}',
          provider: 'gemini-mock',
          model: 'mock-flash',
          durationMs: 12,
        });
      await request(app.getHttpServer())
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ text: 'You are terrible and awful' })
        .expect(422);

      // Timeout -> 503
      mockAi.handler = () => Promise.reject(new AiProviderError('TIMEOUT', 'timed out'));
      await request(app.getHttpServer())
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ text: 'Nice ball!' })
        .expect(503);

      // Unconfigured / outage -> 503
      mockAi.handler = () => Promise.reject(new AiProviderError('UNCONFIGURED', 'no key'));
      await request(app.getHttpServer())
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ text: 'Go team!' })
        .expect(503);

      await new Promise((r) => setTimeout(r, 80));
      expect(await dataSource.getRepository(ChatMessage).count()).toBe(0);
      expect(chatEvents).toHaveLength(0);

      // Ensure DB rollback on save failure also emits no broadcast
      mockAi.handler = () =>
        Promise.resolve({
          text: '{"allowed":true,"category":"SAFE"}',
          provider: 'gemini-mock',
          model: 'mock-flash',
          durationMs: 5,
        });
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const originalSave = EntityManager.prototype.save;
      const saveSpy = jest
        .spyOn(EntityManager.prototype, 'save')
        .mockImplementation(async function (this: EntityManager, ...args: unknown[]) {
          const entity = args.length === 1 ? args[0] : args[1];
          if (entity && typeof entity === 'object' && 'moderationProvider' in entity) {
            throw new Error('Simulated chat insert failure');
          }
          return (originalSave as (...a: unknown[]) => Promise<unknown>).apply(this, args);
        });

      await request(app.getHttpServer())
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fan2Token}`)
        .send({ text: 'Should roll back' })
        .expect(500);
      saveSpy.mockRestore();

      await new Promise((r) => setTimeout(r, 80));
      expect(await dataSource.getRepository(ChatMessage).count()).toBe(0);
      expect(chatEvents).toHaveLength(0);
    } finally {
      ws.close();
    }
  });

  it('enforces 5 messages per 10 seconds per user including rejected attempts and concurrent bursts', async () => {
    // Send 7 concurrent requests from fan1 -> exactly 5 reach AI (201), 2 get 429 with Retry-After!
    const results = await Promise.all(
      Array.from({ length: 7 }, (_, i) =>
        request(app.getHttpServer())
          .post('/api/matches/demo/chat')
          .set('Authorization', `Bearer ${fan1Token}`)
          .send({ text: `Message ${i + 1}` }),
      ),
    );

    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toStrictEqual([201, 201, 201, 201, 201, 429, 429]);
    const throttled = results.find((r) => r.status === 429);
    expect(throttled?.headers['retry-after']).toBeDefined();

    // Another user (fan2) is completely unaffected
    await request(app.getHttpServer())
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ text: 'Independent user works!' })
      .expect(201);
  });
});
