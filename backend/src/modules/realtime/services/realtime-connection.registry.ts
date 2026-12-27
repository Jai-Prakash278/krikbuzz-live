import { randomUUID } from 'crypto';
import { Injectable } from '@nestjs/common';
import type { WebSocket } from 'ws';
import { BallWsEvent } from '../types/realtime-events';

export type RealtimeConnectionState = 'REPLAYING' | 'LIVE';

export interface ConnectionEntry {
  readonly id: string;
  readonly matchId: string;
  readonly socket: WebSocket;
  state: RealtimeConnectionState;
  lastSentSeq: number;
  readonly bufferedEvents: Map<number, BallWsEvent>;
  isAlive: boolean;
  closed: boolean;
}

@Injectable()
export class RealtimeConnectionRegistry {
  private readonly connectionsById = new Map<string, ConnectionEntry>();
  private readonly roomsByMatchId = new Map<string, Set<ConnectionEntry>>();

  register(matchId: string, socket: WebSocket, initialLastSentSeq: number): ConnectionEntry {
    const entry: ConnectionEntry = {
      id: randomUUID(),
      matchId,
      socket,
      state: 'REPLAYING',
      lastSentSeq: initialLastSentSeq,
      bufferedEvents: new Map<number, BallWsEvent>(),
      isAlive: true,
      closed: false,
    };

    this.connectionsById.set(entry.id, entry);

    let room = this.roomsByMatchId.get(matchId);
    if (!room) {
      room = new Set<ConnectionEntry>();
      this.roomsByMatchId.set(matchId, room);
    }
    room.add(entry);

    return entry;
  }

  unregister(entry: ConnectionEntry): void {
    entry.closed = true;
    entry.bufferedEvents.clear();
    this.connectionsById.delete(entry.id);

    const room = this.roomsByMatchId.get(entry.matchId);
    if (room) {
      room.delete(entry);
      if (room.size === 0) {
        this.roomsByMatchId.delete(entry.matchId);
      }
    }
  }

  getRoom(matchId: string): ReadonlySet<ConnectionEntry> | undefined {
    return this.roomsByMatchId.get(matchId);
  }

  getRoomConnectionCount(matchId: string): number {
    return this.roomsByMatchId.get(matchId)?.size ?? 0;
  }

  getAllConnections(): IterableIterator<ConnectionEntry> {
    return this.connectionsById.values();
  }

  getTotalConnections(): number {
    return this.connectionsById.size;
  }

  clearAll(): void {
    for (const entry of this.connectionsById.values()) {
      entry.closed = true;
      entry.bufferedEvents.clear();
    }
    this.connectionsById.clear();
    this.roomsByMatchId.clear();
  }
}
