import { Injectable, Logger } from '@nestjs/common';
import { BallCommittedEvent, BallCommittedListener } from './ball-committed.event';

/**
 * In-process typed event bus for committed deliveries.
 *
 * Guarantees strict ascending `seq` publication order per matchId even when
 * concurrent database transactions commit out of order across event-loop ticks.
 * Future WebSocket (P4) and Gemini AI commentary (P7) modules subscribe here.
 */
@Injectable()
export class BallEventBusService {
  private readonly logger = new Logger(BallEventBusService.name);
  private readonly listeners = new Set<BallCommittedListener>();
  private readonly lastPublishedSeqByMatch = new Map<string, number>();
  private readonly pendingByMatch = new Map<string, Map<number, BallCommittedEvent>>();

  subscribe(listener: BallCommittedListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  seedLastSeq(matchId: string, lastSeq: number): void {
    const current = this.lastPublishedSeqByMatch.get(matchId);
    if (current === undefined || lastSeq > current) {
      this.lastPublishedSeqByMatch.set(matchId, lastSeq);
    }
  }

  /**
   * Clears in-memory sequence cursor for a match.
   * Intended strictly for isolated test cleanup (production sequences never reset).
   */
  resetMatch(matchId: string): void {
    this.lastPublishedSeqByMatch.delete(matchId);
    this.pendingByMatch.delete(matchId);
  }

  publish(event: BallCommittedEvent): void {
    const lastSeq = this.lastPublishedSeqByMatch.get(event.matchId);

    // First observed event for this match establishes the cursor immediately
    if (lastSeq === undefined || event.seq === lastSeq + 1) {
      this.emitToListeners(event);
      this.lastPublishedSeqByMatch.set(event.matchId, event.seq);
      this.flushBuffered(event.matchId);
      return;
    }

    if (event.seq <= lastSeq) {
      // Duplicate or already-published sequence — ignore defensively
      return;
    }

    // Event arrived ahead of an in-flight earlier commit; buffer until gap closes
    let buffer = this.pendingByMatch.get(event.matchId);
    if (!buffer) {
      buffer = new Map<number, BallCommittedEvent>();
      this.pendingByMatch.set(event.matchId, buffer);
    }
    buffer.set(event.seq, event);
  }

  private flushBuffered(matchId: string): void {
    const buffer = this.pendingByMatch.get(matchId);
    if (!buffer || buffer.size === 0) {
      return;
    }

    let nextSeq = (this.lastPublishedSeqByMatch.get(matchId) ?? 0) + 1;
    while (buffer.has(nextSeq)) {
      const nextEvent = buffer.get(nextSeq)!;
      buffer.delete(nextSeq);
      this.emitToListeners(nextEvent);
      this.lastPublishedSeqByMatch.set(matchId, nextSeq);
      nextSeq += 1;
    }

    if (buffer.size === 0) {
      this.pendingByMatch.delete(matchId);
    }
  }

  private emitToListeners(event: BallCommittedEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error: unknown) {
        this.logger.warn(
          `Listener error for match=${event.matchId} seq=${event.seq}: ${
            error instanceof Error ? error.message : 'unknown error'
          }`,
        );
      }
    }
  }
}
