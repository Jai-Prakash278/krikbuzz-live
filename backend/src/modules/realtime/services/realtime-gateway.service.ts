import type { IncomingMessage } from 'http';
import type { Server as HttpServer } from 'http';
import type { Duplex } from 'stream';
import {
  BeforeApplicationShutdown,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import { WebSocket, WebSocketServer } from 'ws';
import { AppConfig } from '../../../config/app.config';
import { RealtimeConfig } from '../../../config/realtime.config';
import { BallCommittedEvent } from '../../matches/events/ball-committed.event';
import { BallEventBusService } from '../../matches/events/ball-event-bus.service';
import { MatchesService } from '../../matches/matches.service';
import {
  BallWsEvent,
  NonBallWsEvent,
  serializeBallEvent,
} from '../types/realtime-events';
import { validateWsUpgradeRequest } from '../utils/ws-upgrade-validator';
import {
  ConnectionEntry,
  RealtimeConnectionRegistry,
} from './realtime-connection.registry';

const WS_CLOSE_POLICY_VIOLATION = 1008;
const WS_CLOSE_TRY_AGAIN_LATER = 1013;

@Injectable()
export class RealtimeGatewayService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(RealtimeGatewayService.name);
  private wss: WebSocketServer | null = null;
  private httpServer: HttpServer | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private unsubscribeBus: (() => void) | null = null;
  private isShuttingDown = false;
  private upgradeListener:
    | ((req: IncomingMessage, socket: Duplex, head: Buffer) => void)
    | null = null;

  constructor(
    private readonly httpAdapterHost: HttpAdapterHost,
    private readonly configService: ConfigService,
    private readonly matchesService: MatchesService,
    private readonly ballEventBus: BallEventBusService,
    private readonly registry: RealtimeConnectionRegistry,
  ) {}

  onApplicationBootstrap(): void {
    const realtimeCfg = this.configService.getOrThrow<RealtimeConfig>('realtime');
    const httpAdapter = this.httpAdapterHost.httpAdapter;
    this.httpServer = httpAdapter.getHttpServer() as HttpServer;

    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: realtimeCfg.maxPayloadBytes,
    });

    this.unsubscribeBus = this.ballEventBus.subscribe((event) => {
      this.handleCommittedBall(event);
    });

    this.upgradeListener = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      void this.handleUpgrade(req, socket, head);
    };
    this.httpServer.on('upgrade', this.upgradeListener);

    this.heartbeatTimer = setInterval(() => {
      this.runHeartbeat();
    }, realtimeCfg.heartbeatIntervalMs);
    this.heartbeatTimer.unref();

    this.logger.log(
      `Native WebSocket server attached at /ws (heartbeat=${realtimeCfg.heartbeatIntervalMs}ms, maxConnections=${realtimeCfg.maxConnections})`,
    );
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.isShuttingDown = true;

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    if (this.unsubscribeBus) {
      this.unsubscribeBus();
      this.unsubscribeBus = null;
    }

    if (this.httpServer && this.upgradeListener) {
      this.httpServer.off('upgrade', this.upgradeListener);
      this.upgradeListener = null;
    }

    for (const entry of Array.from(this.registry.getAllConnections())) {
      this.registry.unregister(entry);
      if (
        entry.socket.readyState === WebSocket.OPEN ||
        entry.socket.readyState === WebSocket.CONNECTING
      ) {
        entry.socket.close(1001, 'Server shutting down');
      }
    }

    if (this.wss) {
      await new Promise<void>((resolve) => {
        this.wss!.close(() => resolve());
      });
      this.wss = null;
    }

    this.registry.clearAll();
  }

  /**
   * Reusable match-scoped broadcast for future non-ball events (chat, commentary,
   * leaderboard, prediction_settled, innings_summary).
   * Does NOT advance any connection's ball `lastSentSeq` cursor.
   */
  broadcastMatchEvent<TPayload>(event: NonBallWsEvent<TPayload>): void {
    const room = this.registry.getRoom(event.matchId);
    if (!room || room.size === 0) {
      return;
    }

    const serialized = JSON.stringify(event);
    const realtimeCfg = this.configService.getOrThrow<RealtimeConfig>('realtime');

    for (const entry of Array.from(room)) {
      this.safeSendSerialized(entry, serialized, realtimeCfg.maxBufferedBytes);
    }
  }

  getConnectionCount(): number {
    return this.registry.getTotalConnections();
  }

  private async handleUpgrade(
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): Promise<void> {
    if (this.isShuttingDown || !this.wss) {
      this.rejectUpgrade(socket, 503, 'Service Unavailable');
      return;
    }

    const appCfg = this.configService.getOrThrow<AppConfig>('app');
    const realtimeCfg = this.configService.getOrThrow<RealtimeConfig>('realtime');

    const validation = validateWsUpgradeRequest(
      req.url,
      req.headers.origin,
      appCfg.corsOrigins,
    );
    if (!validation.ok) {
      this.rejectUpgrade(socket, validation.statusCode, validation.message);
      return;
    }

    if (this.registry.getTotalConnections() >= realtimeCfg.maxConnections) {
      this.rejectUpgrade(socket, 503, 'WebSocket connection limit reached');
      return;
    }

    let currentLastSeq: number | null;
    try {
      currentLastSeq = await this.matchesService.getMatchLastSeq(validation.matchId);
    } catch {
      this.rejectUpgrade(socket, 500, 'Unable to validate match state');
      return;
    }

    if (currentLastSeq === null) {
      this.rejectUpgrade(socket, 404, 'Match not found');
      return;
    }

    if (validation.since > currentLastSeq) {
      this.rejectUpgrade(
        socket,
        400,
        'since cursor exceeds latest persisted sequence',
      );
      return;
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.onConnection(ws, validation.matchId, validation.since);
    });
  }

  private onConnection(ws: WebSocket, matchId: string, since: number): void {
    // Step 1: Register in REPLAYING state BEFORE capturing replay high-water mark
    // so live committed events arriving during replay are buffered (never missed).
    const entry = this.registry.register(matchId, ws, since);

    ws.on('pong', () => {
      entry.isAlive = true;
    });

    ws.on('message', () => {
      // Do not accept client-supplied ball events or simulator commands
      this.closeConnection(entry, WS_CLOSE_POLICY_VIOLATION, 'Client messages are not accepted');
    });

    ws.on('close', () => {
      this.registry.unregister(entry);
    });

    ws.on('error', (error: Error) => {
      this.logger.warn(`WebSocket error on conn=${entry.id}: ${error.message}`);
      this.registry.unregister(entry);
    });

    void this.runReplayToLiveHandoff(entry, since);
  }

  private async runReplayToLiveHandoff(
    entry: ConnectionEntry,
    since: number,
  ): Promise<void> {
    const realtimeCfg = this.configService.getOrThrow<RealtimeConfig>('realtime');

    try {
      // Step 2: Capture authoritative high-water mark H from PostgreSQL
      const highWaterSeq = await this.matchesService.getMatchLastSeq(entry.matchId);
      if (entry.closed) {
        return;
      }

      if (highWaterSeq === null) {
        this.closeConnection(entry, WS_CLOSE_POLICY_VIOLATION, 'Match not found');
        return;
      }

      if (since > highWaterSeq) {
        this.closeConnection(entry, WS_CLOSE_POLICY_VIOLATION, 'Invalid future sequence cursor');
        return;
      }

      // Step 3: Stream persisted deliveries (since, H] in bounded batches, ascending order
      let cursor = since;
      while (cursor < highWaterSeq && !entry.closed) {
        const batch = await this.matchesService.getBallsInRange(
          entry.matchId,
          cursor,
          highWaterSeq,
          realtimeCfg.replayBatchSize,
        );
        if (entry.closed) {
          return;
        }
        if (batch.length === 0) {
          break;
        }

        for (const ball of batch) {
          if (entry.closed) {
            return;
          }
          const event = serializeBallEvent(ball);
          if (!this.sendBallToEntry(entry, event, realtimeCfg.maxBufferedBytes)) {
            return;
          }
          cursor = event.seq;
        }
      }

      // Step 4: Drain buffered live events in ascending sequence order,
      // recovering any sequence gap from PostgreSQL before advancing.
      while (!entry.closed && entry.bufferedEvents.size > 0) {
        const sortedSeqs = Array.from(entry.bufferedEvents.keys()).sort((a, b) => a - b);
        const nextBufferedSeq = sortedSeqs[0];

        if (nextBufferedSeq <= entry.lastSentSeq) {
          entry.bufferedEvents.delete(nextBufferedSeq);
          continue;
        }

        if (nextBufferedSeq > entry.lastSentSeq + 1) {
          const recovered = await this.sendRangeFromDb(
            entry,
            entry.lastSentSeq,
            nextBufferedSeq - 1,
            realtimeCfg.replayBatchSize,
            realtimeCfg.maxBufferedBytes,
          );
          if (!recovered || entry.closed) {
            return;
          }
          continue;
        }

        const nextEvent = entry.bufferedEvents.get(nextBufferedSeq)!;
        entry.bufferedEvents.delete(nextBufferedSeq);

        if (!this.sendBallToEntry(entry, nextEvent, realtimeCfg.maxBufferedBytes)) {
          return;
        }
      }

      // Step 5: Atomically transition to LIVE once replay & drain are empty
      if (!entry.closed) {
        entry.state = 'LIVE';
      }
    } catch (error: unknown) {
      this.logger.warn(
        `Replay failed for match=${entry.matchId} conn=${entry.id}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      this.closeConnection(entry, WS_CLOSE_TRY_AGAIN_LATER, 'Replay temporarily unavailable');
    }
  }

  private async sendRangeFromDb(
    entry: ConnectionEntry,
    afterSeq: number,
    upToSeq: number,
    batchSize: number,
    maxBufferedBytes: number,
  ): Promise<boolean> {
    let cursor = afterSeq;
    while (cursor < upToSeq && !entry.closed) {
      const batch = await this.matchesService.getBallsInRange(
        entry.matchId,
        cursor,
        upToSeq,
        batchSize,
      );
      if (entry.closed || batch.length === 0) {
        return !entry.closed;
      }

      for (const ball of batch) {
        const event = serializeBallEvent(ball);
        if (!this.sendBallToEntry(entry, event, maxBufferedBytes)) {
          return false;
        }
        cursor = event.seq;
      }
    }
    return true;
  }

  private handleCommittedBall(committed: BallCommittedEvent): void {
    const room = this.registry.getRoom(committed.matchId);
    if (!room || room.size === 0) {
      return;
    }

    const ballEvent = serializeBallEvent(committed.ball);
    // Serialize once per committed delivery and reuse for all LIVE subscribers
    const serialized = JSON.stringify(ballEvent);
    const realtimeCfg = this.configService.getOrThrow<RealtimeConfig>('realtime');

    for (const entry of Array.from(room)) {
      if (entry.closed) {
        continue;
      }

      if (entry.state === 'REPLAYING') {
        if (ballEvent.seq > entry.lastSentSeq) {
          entry.bufferedEvents.set(ballEvent.seq, ballEvent);
        }
        continue;
      }

      // LIVE state: suppress duplicates
      if (ballEvent.seq <= entry.lastSentSeq) {
        continue;
      }

      // Defensive gap protection: close so client reconnects cleanly from lastSentSeq
      if (ballEvent.seq > entry.lastSentSeq + 1) {
        this.closeConnection(entry, WS_CLOSE_TRY_AGAIN_LATER, 'Sequence gap detected');
        continue;
      }

      const sent = this.safeSendSerialized(entry, serialized, realtimeCfg.maxBufferedBytes);
      if (sent) {
        entry.lastSentSeq = ballEvent.seq;
      }
    }
  }

  private sendBallToEntry(
    entry: ConnectionEntry,
    event: BallWsEvent,
    maxBufferedBytes: number,
  ): boolean {
    if (event.seq <= entry.lastSentSeq) {
      return true;
    }
    const serialized = JSON.stringify(event);
    const sent = this.safeSendSerialized(entry, serialized, maxBufferedBytes);
    if (sent) {
      entry.lastSentSeq = event.seq;
    }
    return sent;
  }

  private safeSendSerialized(
    entry: ConnectionEntry,
    serialized: string,
    maxBufferedBytes: number,
  ): boolean {
    if (entry.closed || entry.socket.readyState !== WebSocket.OPEN) {
      this.registry.unregister(entry);
      return false;
    }

    if (entry.socket.bufferedAmount > maxBufferedBytes) {
      this.logger.warn(
        `Closing slow WebSocket consumer conn=${entry.id} bufferedAmount=${entry.socket.bufferedAmount}`,
      );
      this.closeConnection(entry, WS_CLOSE_TRY_AGAIN_LATER, 'Slow consumer');
      return false;
    }

    try {
      entry.socket.send(serialized);
      return true;
    } catch (error: unknown) {
      this.logger.warn(`Failed sending on conn=${entry.id}: ${error instanceof Error ? error.message : 'send error'}`);
      this.registry.unregister(entry);
      return false;
    }
  }

  private closeConnection(entry: ConnectionEntry, code: number, reason: string): void {
    const alreadyClosed = entry.closed;
    this.registry.unregister(entry);
    if (
      !alreadyClosed &&
      (entry.socket.readyState === WebSocket.OPEN ||
        entry.socket.readyState === WebSocket.CONNECTING)
    ) {
      try {
        entry.socket.close(code, reason);
      } catch {
        entry.socket.terminate();
      }
    }
  }

  private runHeartbeat(): void {
    for (const entry of Array.from(this.registry.getAllConnections())) {
      if (entry.closed) {
        this.registry.unregister(entry);
        continue;
      }

      if (!entry.isAlive) {
        this.registry.unregister(entry);
        try {
          entry.socket.terminate();
        } catch {
          // Ignore terminate error on already dead socket
        }
        continue;
      }

      entry.isAlive = false;
      if (entry.socket.readyState === WebSocket.OPEN) {
        try {
          entry.socket.ping();
        } catch {
          this.registry.unregister(entry);
        }
      }
    }
  }

  private rejectUpgrade(socket: Duplex, statusCode: number, message: string): void {
    const statusText =
      statusCode === 400
        ? 'Bad Request'
        : statusCode === 403
          ? 'Forbidden'
          : statusCode === 404
            ? 'Not Found'
            : statusCode === 503
              ? 'Service Unavailable'
              : 'Internal Server Error';
    const body = JSON.stringify({ statusCode, message });
    socket.write(
      `HTTP/1.1 ${statusCode} ${statusText}\r\n` +
        `Content-Type: application/json\r\n` +
        `Content-Length: ${Buffer.byteLength(body)}\r\n` +
        `Connection: close\r\n\r\n${body}`,
    );
    socket.destroy();
  }
}
