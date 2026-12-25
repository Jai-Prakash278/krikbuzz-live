import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import { WebSocket } from 'ws';
import { BallDto } from '../../matches/dto/ball-response.dto';
import { MatchSummaryDto } from '../../matches/dto/match-response.dto';
import {
  CommentarySource,
  CommentaryStatus,
} from '../../matches/entities/ball.entity';
import { DeliveryOutcome } from '../../matches/enums/match.enums';
import { BallCommittedEvent } from '../../matches/events/ball-committed.event';
import { BallEventBusService } from '../../matches/events/ball-event-bus.service';
import { MatchesService } from '../../matches/matches.service';
import { RealtimeConnectionRegistry } from './realtime-connection.registry';
import { RealtimeGatewayService } from './realtime-gateway.service';

function makeBall(seq: number, matchId = 'demo'): BallDto {
  return {
    id: `ball-${seq}`,
    matchId,
    cycleNumber: 1,
    inningsNumber: 1,
    seq,
    overNumber: Math.floor((seq - 1) / 6),
    deliveryInOver: ((seq - 1) % 6) + 1,
    overs: `${Math.floor(seq / 6)}.${seq % 6}`,
    batterId: 'p1',
    batterName: 'Aarav Sharma',
    bowlerId: 'p2',
    bowlerName: 'Lachlan Price',
    outcome: DeliveryOutcome.SINGLE,
    batterRuns: 1,
    extraRuns: 0,
    totalRuns: 1,
    isLegal: true,
    isWicket: false,
    scoreAfter: seq,
    wicketsAfter: 0,
    legalBallsAfter: seq,
    commentary: `Ball ${seq} commentary.`,
    commentarySource: CommentarySource.TEMPLATE,
    commentaryStatus: CommentaryStatus.PENDING,
    createdAt: '2026-12-25T10:00:00.000Z',
  };
}

function makeCommitted(seq: number, matchId = 'demo'): BallCommittedEvent {
  const ball = makeBall(seq, matchId);
  return {
    type: 'ball',
    matchId,
    cycleNumber: 1,
    inningsNumber: 1,
    overNumber: ball.overNumber,
    deliveryInOver: ball.deliveryInOver,
    seq,
    ball,
    match: {} as MatchSummaryDto,
    overCompleted: false,
    inningsCompleted: false,
    matchCompleted: false,
    committedAt: ball.createdAt,
  };
}

interface MockSocket {
  readyState: number;
  bufferedAmount: number;
  sent: string[];
  closedWith: Array<{ code: number; reason: string }>;
  terminated: boolean;
  handlers: Map<string, (...args: unknown[]) => void>;
  on: (event: string, fn: (...args: unknown[]) => void) => void;
  send: (data: string) => void;
  close: (code: number, reason: string) => void;
  terminate: () => void;
  ping: () => void;
}

function createMockSocket(bufferedAmount = 0): MockSocket {
  const handlers = new Map<string, (...args: unknown[]) => void>();
  const mock: MockSocket = {
    readyState: WebSocket.OPEN,
    bufferedAmount,
    sent: [],
    closedWith: [],
    terminated: false,
    handlers,
    on(event, fn) {
      handlers.set(event, fn);
    },
    send(data) {
      mock.sent.push(data);
    },
    close(code, reason) {
      mock.closedWith.push({ code, reason });
      mock.readyState = WebSocket.CLOSED;
      handlers.get('close')?.();
    },
    terminate() {
      mock.terminated = true;
      mock.readyState = WebSocket.CLOSED;
    },
    ping() {
      // no-op
    },
  };
  return mock;
}

describe('RealtimeGatewayService deterministic replay & backpressure', () => {
  function createHarness(matchesService: Partial<MatchesService>, maxBufferedBytes = 1048576) {
    const bus = new BallEventBusService();
    const registry = new RealtimeConnectionRegistry();
    const configService = {
      getOrThrow: (key: string) => {
        if (key === 'realtime') {
          return {
            heartbeatIntervalMs: 30000,
            maxConnections: 200,
            maxPayloadBytes: 4096,
            maxBufferedBytes,
            replayBatchSize: 2,
          };
        }
        return { corsOrigins: ['http://localhost:5173'] };
      },
    } as unknown as ConfigService;

    const gateway = new RealtimeGatewayService(
      {} as HttpAdapterHost,
      configService,
      matchesService as MatchesService,
      bus,
      registry,
    );

    // Subscribe directly to bus just like onApplicationBootstrap
    bus.subscribe((evt) => {
      (gateway as unknown as { handleCommittedBall: (e: BallCommittedEvent) => void }).handleCommittedBall(evt);
    });

    return { bus, registry, gateway };
  }

  it('buffers live events arriving during historical DB query and recovers gaps with zero dupes/misses', async () => {
    let resolveHistory!: (balls: BallDto[]) => void;
    const historyPromise = new Promise<BallDto[]>((resolve) => {
      resolveHistory = resolve;
    });

    const getBallsInRange = jest
      .fn()
      // Initial replay query (since=2, H=4) pauses while seq 5 & 6 arrive live!
      .mockImplementationOnce(() => historyPromise)
      // Gap recovery query if seq 6 arrives before seq 5
      .mockImplementationOnce((_m: string, after: number, upTo: number) => {
        const list: BallDto[] = [];
        for (let s = after + 1; s <= upTo; s += 1) {
          list.push(makeBall(s));
        }
        return Promise.resolve(list);
      });

    const matchesService: Partial<MatchesService> = {
      getMatchLastSeq: jest.fn().mockResolvedValue(4),
      getBallsInRange,
    };

    const { bus, registry, gateway } = createHarness(matchesService);
    const socket = createMockSocket();

    // Trigger connection starting at since=2
    (gateway as unknown as { onConnection: (ws: WebSocket, m: string, s: number) => void }).onConnection(
      socket as unknown as WebSocket,
      'demo',
      2,
    );

    // Let getMatchLastSeq resolve and pause inside getBallsInRange
    await Promise.resolve();
    await Promise.resolve();

    // While DB query is paused: duplicate seq 4 + out-of-order seq 6 arrive live!
    bus.seedLastSeq('demo', 3);
    bus.publish(makeCommitted(4));
    // Simulate gap in buffer directly (e.g. seq 5 committed while seq 6 arrived ahead)
    const entry = Array.from(registry.getAllConnections())[0];
    entry.bufferedEvents.set(6, { type: 'ball', ...makeBall(6) });

    // Resume historical query with balls [3, 4]
    resolveHistory([makeBall(3), makeBall(4)]);

    // Wait for async drain & gap recovery to settle
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));

    const sentSeqs = socket.sent.map((raw) => (JSON.parse(raw) as { seq: number }).seq);
    expect(sentSeqs).toStrictEqual([3, 4, 5, 6]);
    expect(entry.state).toBe('LIVE');

    // Live seq 7 delivers immediately
    bus.seedLastSeq('demo', 6);
    bus.publish(makeCommitted(7));
    expect(socket.sent.map((raw) => (JSON.parse(raw) as { seq: number }).seq)).toStrictEqual([
      3, 4, 5, 6, 7,
    ]);
  });

  it('closes slow consumer when bufferedAmount exceeds maxBufferedBytes', async () => {
    const matchesService: Partial<MatchesService> = {
      getMatchLastSeq: jest.fn().mockResolvedValue(0),
      getBallsInRange: jest.fn().mockResolvedValue([]),
    };

    const { bus, registry, gateway } = createHarness(matchesService, 100);
    const slowSocket = createMockSocket(500);

    (gateway as unknown as { onConnection: (ws: WebSocket, m: string, s: number) => void }).onConnection(
      slowSocket as unknown as WebSocket,
      'demo',
      0,
    );
    await new Promise((r) => setImmediate(r));

    bus.publish(makeCommitted(1));
    expect(slowSocket.closedWith.length).toBe(1);
    expect(slowSocket.closedWith[0].code).toBe(1013);
    expect(registry.getTotalConnections()).toBe(0);
  });

  it('does not advance ball seq cursor when broadcasting non-ball match events', async () => {
    const matchesService: Partial<MatchesService> = {
      getMatchLastSeq: jest.fn().mockResolvedValue(0),
      getBallsInRange: jest.fn().mockResolvedValue([]),
    };

    const { registry, gateway } = createHarness(matchesService);
    const socket = createMockSocket();

    (gateway as unknown as { onConnection: (ws: WebSocket, m: string, s: number) => void }).onConnection(
      socket as unknown as WebSocket,
      'demo',
      0,
    );
    await new Promise((r) => setImmediate(r));

    gateway.broadcastMatchEvent({
      type: 'commentary',
      matchId: 'demo',
      payload: { text: 'Great shot!' },
      timestamp: '2026-12-25T10:00:00.000Z',
    });

    const entry = Array.from(registry.getAllConnections())[0];
    expect(entry.lastSentSeq).toBe(0);
    expect(socket.sent).toHaveLength(1);
    expect((JSON.parse(socket.sent[0]) as { type: string }).type).toBe('commentary');
  });

  it('terminates unresponsive socket on heartbeat', async () => {
    const matchesService: Partial<MatchesService> = {
      getMatchLastSeq: jest.fn().mockResolvedValue(0),
      getBallsInRange: jest.fn().mockResolvedValue([]),
    };

    const { registry, gateway } = createHarness(matchesService);
    const socket = createMockSocket();

    (gateway as unknown as { onConnection: (ws: WebSocket, m: string, s: number) => void }).onConnection(
      socket as unknown as WebSocket,
      'demo',
      0,
    );
    await new Promise((r) => setImmediate(r));

    // First heartbeat marks isAlive=false and pings
    (gateway as unknown as { runHeartbeat: () => void }).runHeartbeat();
    expect(socket.terminated).toBe(false);

    // Without pong, second heartbeat terminates and unregisters
    (gateway as unknown as { runHeartbeat: () => void }).runHeartbeat();
    expect(socket.terminated).toBe(true);
    expect(registry.getTotalConnections()).toBe(0);
  });
});
