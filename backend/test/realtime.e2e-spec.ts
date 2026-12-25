import * as crypto from 'crypto';
import * as path from 'path';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as dotenv from 'dotenv';
import { Server } from 'http';
import { DataSource } from 'typeorm';
import { WebSocket } from 'ws';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { DemoMatchInitializerService } from '../src/modules/matches/demo-match-initializer.service';
import { DeliveryOutcome } from '../src/modules/matches/enums/match.enums';
import { BallEventBusService } from '../src/modules/matches/events/ball-event-bus.service';
import { RealtimeGatewayService } from '../src/modules/realtime/services/realtime-gateway.service';
import { BallWsEvent } from '../src/modules/realtime/types/realtime-events';
import { DeliveryProcessorService } from '../src/modules/simulator/delivery-processor.service';

interface WsClientHandle {
  ws: WebSocket;
  events: BallWsEvent[];
  waitForCount: (count: number, timeoutMs?: number) => Promise<BallWsEvent[]>;
  close: () => Promise<void>;
}

function connectWs(url: string, options?: { origin?: string }): Promise<WsClientHandle> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, options?.origin ? { origin: options.origin } : undefined);
    const events: BallWsEvent[] = [];
    const waiters: Array<{ count: number; resolve: (e: BallWsEvent[]) => void; timer: NodeJS.Timeout }> = [];

    ws.on('message', (raw: Buffer | string) => {
      const text = typeof raw === 'string' ? raw : raw.toString('utf8');
      const parsed = JSON.parse(text) as BallWsEvent & { type: string };
      // Only track ball events in ball replay assertions (non-ball events like
      // prediction_window and leaderboard do not carry a ball seq cursor)
      if (parsed.type !== 'ball') {
        return;
      }
      events.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        if (events.length >= waiters[i].count) {
          clearTimeout(waiters[i].timer);
          const w = waiters.splice(i, 1)[0];
          w.resolve([...events]);
        }
      }
    });

    ws.once('open', () => {
      resolve({
        ws,
        events,
        waitForCount: (count: number, timeoutMs = 4000) => {
          if (events.length >= count) {
            return Promise.resolve([...events]);
          }
          return new Promise<BallWsEvent[]>((res, rej) => {
            const timer = setTimeout(() => {
              rej(new Error(`Timed out waiting for ${count} WS events (received ${events.length})`));
            }, timeoutMs);
            waiters.push({ count, resolve: res, timer });
          });
        },
        close: () =>
          new Promise<void>((res) => {
            if (ws.readyState === WebSocket.CLOSED) {
              res();
              return;
            }
            ws.once('close', () => res());
            ws.close();
          }),
      });
    });

    ws.once('unexpected-response', (_req, res) => {
      reject(new Error(`Unexpected HTTP status ${res.statusCode}`));
    });
    ws.once('error', (err) => reject(err));
  });
}

function expectUpgradeRejected(url: string, expectedStatus: number, origin?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, origin ? { origin } : undefined);
    ws.once('open', () => {
      ws.close();
      reject(new Error(`Expected upgrade rejection ${expectedStatus}, but socket opened`));
    });
    ws.once('unexpected-response', (_req, res) => {
      res.resume();
      if (res.statusCode === expectedStatus) {
        resolve();
      } else {
        reject(new Error(`Expected HTTP ${expectedStatus}, got ${res.statusCode}`));
      }
    });
    ws.once('error', () => {
      // Handled by unexpected-response
    });
  });
}

describe('Realtime Native WebSocket (live PostgreSQL E2E)', () => {
  let app: INestApplication<Server>;
  let dataSource: DataSource;
  let demoInitializer: DemoMatchInitializerService;
  let deliveryProcessor: DeliveryProcessorService;
  let eventBus: BallEventBusService;
  let gateway: RealtimeGatewayService;
  let baseWsUrl: string;

  async function resetDb(): Promise<void> {
    const dbCheck = await dataSource.query<Array<{ db: string }>>(
      'SELECT current_database() AS db',
    );
    if (dbCheck[0]?.db !== 'krikbuzz_live_test') {
      throw new Error(`Safety abort: expected krikbuzz_live_test, got ${dbCheck[0]?.db}`);
    }
    await dataSource.query('DELETE FROM "balls"');
    await dataSource.query('DELETE FROM "innings"');
    await dataSource.query('DELETE FROM "matches"');
    await dataSource.query('DELETE FROM "players"');
    await dataSource.query('DELETE FROM "teams"');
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
    process.env.CORS_ORIGINS = 'http://localhost:5173';
    process.env.WS_HEARTBEAT_INTERVAL_MS = '30000';
    process.env.WS_MAX_CONNECTIONS = '200';
    process.env.WS_REPLAY_BATCH_SIZE = '2';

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
    gateway = app.get(RealtimeGatewayService);
  });

  beforeEach(async () => {
    await resetDb();
    await demoInitializer.initializeDemoMatch();
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await resetDb();
    }
    if (app) {
      await app.close();
    }
  });

  it('rejects invalid paths, missing/unknown matchId, bad/future since, and disallowed Origin', async () => {
    await expectUpgradeRejected(`${baseWsUrl}/api/ws?matchId=demo`, 404);
    await expectUpgradeRejected(`${baseWsUrl}/ws/?matchId=demo`, 404);
    await expectUpgradeRejected(`${baseWsUrl}/ws`, 400);
    await expectUpgradeRejected(`${baseWsUrl}/ws?matchId=demo&matchId=other`, 400);
    await expectUpgradeRejected(`${baseWsUrl}/ws?matchId=demo&since=-1`, 400);
    await expectUpgradeRejected(`${baseWsUrl}/ws?matchId=demo&since=1.5`, 400);
    await expectUpgradeRejected(`${baseWsUrl}/ws?matchId=unknown&since=0`, 404);
    // Future cursor (lastSeq is currently 0)
    await expectUpgradeRejected(`${baseWsUrl}/ws?matchId=demo&since=1`, 400);
    // Disallowed browser Origin
    await expectUpgradeRejected(`${baseWsUrl}/ws?matchId=demo&since=0`, 403, 'https://evil.example');

    // Allowed browser Origin succeeds
    const browserClient = await connectWs(`${baseWsUrl}/ws?matchId=demo&since=0`, {
      origin: 'http://localhost:5173',
    });
    await browserClient.close();
  });

  it('replays historical deliveries in ascending order and broadcasts live deliveries across match cycles', async () => {
    // Bowl 10 wickets (cycle 1 inn 1 ends at seq 10) + 1 FOUR (cycle 1 inn 2 wins at seq 11) + 1 SINGLE (cycle 2 seq 12)
    for (let i = 0; i < 10; i += 1) {
      await deliveryProcessor.processNextDelivery('demo', {
        outcomeOverride: DeliveryOutcome.WICKET,
      });
    }
    await deliveryProcessor.processNextDelivery('demo', {
      outcomeOverride: DeliveryOutcome.FOUR,
    });
    await deliveryProcessor.processNextDelivery('demo', {
      outcomeOverride: DeliveryOutcome.SINGLE,
    });

    // Connect from intermediate seq=8 (tests bounded batch replay of size 2 across cycle boundary!)
    const client = await connectWs(`${baseWsUrl}/ws?matchId=demo&since=8`);
    try {
      const replayed = await client.waitForCount(4);
      expect(replayed.map((e) => e.seq)).toStrictEqual([9, 10, 11, 12]);
      expect(replayed[0].type).toBe('ball');
      expect(typeof replayed[0].seq).toBe('number');
      expect(replayed[0].cycleNumber).toBe(1);
      expect(replayed[3].cycleNumber).toBe(2);

      // Live delivery broadcasts immediately
      await deliveryProcessor.processNextDelivery('demo', {
        outcomeOverride: DeliveryOutcome.SIX,
      });
      const withLive = await client.waitForCount(5);
      expect(withLive.map((e) => e.seq)).toStrictEqual([9, 10, 11, 12, 13]);
      expect(withLive[4].outcome).toBe(DeliveryOutcome.SIX);
    } finally {
      await client.close();
    }
  });

  it('recovers missed deliveries on reconnect and broadcasts simultaneously to multiple clients', async () => {
    const c1 = await connectWs(`${baseWsUrl}/ws?matchId=demo&since=0`);
    const c2 = await connectWs(`${baseWsUrl}/ws?matchId=demo&since=0`);

    try {
      // Deliver 3 balls while both are connected
      await Promise.all([
        deliveryProcessor.processNextDelivery('demo', { outcomeOverride: DeliveryOutcome.SINGLE }),
        deliveryProcessor.processNextDelivery('demo', { outcomeOverride: DeliveryOutcome.DOUBLE }),
        deliveryProcessor.processNextDelivery('demo', { outcomeOverride: DeliveryOutcome.FOUR }),
      ]);

      const [e1, e2] = await Promise.all([c1.waitForCount(3), c2.waitForCount(3)]);
      expect(e1.map((e) => e.seq)).toStrictEqual([1, 2, 3]);
      expect(e2.map((e) => e.seq)).toStrictEqual([1, 2, 3]);

      // Disconnect c2, bowl 3 more balls, reconnect c2 from seq=3
      await c2.close();
      for (const outcome of [DeliveryOutcome.DOT, DeliveryOutcome.SIX, DeliveryOutcome.TRIPLE]) {
        await deliveryProcessor.processNextDelivery('demo', { outcomeOverride: outcome });
      }

      const c2Reconnected = await connectWs(`${baseWsUrl}/ws?matchId=demo&since=3`);
      try {
        const recovered = await c2Reconnected.waitForCount(3);
        const c1All = await c1.waitForCount(6);
        expect(recovered.map((e) => e.seq)).toStrictEqual([4, 5, 6]);
        expect(c1All.map((e) => e.seq)).toStrictEqual([1, 2, 3, 4, 5, 6]);
      } finally {
        await c2Reconnected.close();
      }
    } finally {
      await c1.close();
    }

    // Confirm closed connections cleaned up from registry
    await new Promise((r) => setTimeout(r, 50));
    expect(gateway.getConnectionCount()).toBe(0);
  });

  it('closes connection cleanly if client sends unexpected message', async () => {
    const client = await connectWs(`${baseWsUrl}/ws?matchId=demo&since=0`);
    const closed = new Promise<number>((resolve) => {
      client.ws.once('close', (code) => resolve(code));
    });
    client.ws.send(JSON.stringify({ type: 'ball', seq: 999 }));
    expect(await closed).toBe(1008);
  });
});
