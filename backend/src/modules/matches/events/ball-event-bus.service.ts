import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { BallCommittedEvent, BallCommittedListener } from './ball-committed.event';

export const DEFAULT_GAP_FLUSH_TIMEOUT_MS = 1500;
export const DEFAULT_MAX_PENDING_EVENTS_PER_MATCH = 50;

/**
 * In-process typed event bus for committed deliveries.
 *
 * Guarantees strict ascending `seq` publication order per matchId when concurrent
 * transactions commit out of order across event-loop ticks, while preventing
 * permanent deadlock or unbounded memory growth if a commit acknowledgment is
 * ever lost between PostgreSQL COMMIT and `publish()`.
 */
@Injectable()
export class BallEventBusService implements OnModuleDestroy {
  private readonly logger = new Logger(BallEventBusService.name);
  private readonly listeners = new Set<BallCommittedListener>();
  private readonly lastPublishedSeqByMatch = new Map<string, number>();
  private readonly pendingByMatch = new Map<string, Map<number, BallCommittedEvent>>();
  private readonly gapTimersByMatch = new Map<string, NodeJS.Timeout>();
  private gapFlushTimeoutMs = DEFAULT_GAP_FLUSH_TIMEOUT_MS;
  private maxPendingPerMatch = DEFAULT_MAX_PENDING_EVENTS_PER_MATCH;

  onModuleDestroy(): void {
    for (const timer of this.gapTimersByMatch.values()) {
      clearTimeout(timer);
    }
    this.gapTimersByMatch.clear();
  }

  /**
   * Adjusts gap-recovery thresholds (intended for deterministic unit tests).
   */
  configureGapRecovery(timeoutMs: number, maxPending: number): void {
    this.gapFlushTimeoutMs = Math.max(10, Math.floor(timeoutMs));
    this.maxPendingPerMatch = Math.max(1, Math.floor(maxPending));
  }

  subscribe(listener: BallCommittedListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  seedLastSeq(matchId: string, lastSeq: number): void {
    const numericSeq = Number(lastSeq);
    if (!Number.isSafeInteger(numericSeq) || numericSeq < 0) {
      return;
    }
    const current = this.lastPublishedSeqByMatch.get(matchId);
    if (current === undefined || numericSeq > current) {
      this.lastPublishedSeqByMatch.set(matchId, numericSeq);
    }
  }

  /**
   * Clears in-memory sequence cursor for a match.
   * Intended strictly for isolated test cleanup (production sequences never reset).
   */
  resetMatch(matchId: string): void {
    this.clearGapTimer(matchId);
    this.lastPublishedSeqByMatch.delete(matchId);
    this.pendingByMatch.delete(matchId);
  }

  getPendingCount(matchId: string): number {
    return this.pendingByMatch.get(matchId)?.size ?? 0;
  }

  publish(event: BallCommittedEvent): void {
    const lastSeq = this.lastPublishedSeqByMatch.get(event.matchId);

    // First observed event for this match or exact next contiguous sequence
    if (lastSeq === undefined || event.seq === lastSeq + 1) {
      this.emitAndAdvance(event);
      this.flushContiguous(event.matchId);
      if (this.getPendingCount(event.matchId) === 0) {
        this.clearGapTimer(event.matchId);
      }
      return;
    }

    if (event.seq <= lastSeq) {
      // Duplicate or already-published sequence — ignore defensively
      return;
    }

    // Event arrived ahead of an expected seq: buffer briefly for concurrent commits
    let buffer = this.pendingByMatch.get(event.matchId);
    if (!buffer) {
      buffer = new Map<number, BallCommittedEvent>();
      this.pendingByMatch.set(event.matchId, buffer);
    }
    buffer.set(event.seq, event);

    // Bound memory growth and recover immediately if buffer exceeds cap
    if (buffer.size >= this.maxPendingPerMatch) {
      this.forceFlushGap(event.matchId);
      return;
    }

    this.scheduleGapFlush(event.matchId);
  }

  private scheduleGapFlush(matchId: string): void {
    if (this.gapTimersByMatch.has(matchId)) {
      return;
    }
    const timer = setTimeout(() => {
      this.gapTimersByMatch.delete(matchId);
      this.forceFlushGap(matchId);
    }, this.gapFlushTimeoutMs);
    timer.unref();
    this.gapTimersByMatch.set(matchId, timer);
  }

  private clearGapTimer(matchId: string): void {
    const existing = this.gapTimersByMatch.get(matchId);
    if (existing) {
      clearTimeout(existing);
      this.gapTimersByMatch.delete(matchId);
    }
  }

  /**
   * Advances past a permanently missing sequence number (e.g., lost DB COMMIT ack)
   * and emits buffered events in ascending order so downstream WebSocket rooms
   * never deadlock permanently. Connected WS clients seeing a gap reconnect and
   * replay the missing delivery directly from PostgreSQL.
   */
  private forceFlushGap(matchId: string): void {
    this.clearGapTimer(matchId);
    const buffer = this.pendingByMatch.get(matchId);
    if (!buffer || buffer.size === 0) {
      return;
    }

    const sortedSeqs = Array.from(buffer.keys()).sort((a, b) => a - b);
    const prevLastSeq = this.lastPublishedSeqByMatch.get(matchId) ?? 0;
    const nextSeq = sortedSeqs[0];

    this.logger.warn(
      `Ball event gap timeout on match='${matchId}': advancing cursor from seq=${prevLastSeq} to seq=${nextSeq} (buffered=${buffer.size})`,
    );

    const firstEvent = buffer.get(nextSeq)!;
    buffer.delete(nextSeq);
    this.emitAndAdvance(firstEvent);
    this.flushContiguous(matchId);

    // If another hole remains in the buffer, schedule another bounded flush
    if (this.getPendingCount(matchId) > 0) {
      this.scheduleGapFlush(matchId);
    }
  }

  private emitAndAdvance(event: BallCommittedEvent): void {
    // Advance cursor even if a listener throws so future events cannot deadlock
    this.lastPublishedSeqByMatch.set(event.matchId, event.seq);
    this.emitToListeners(event);
  }

  private flushContiguous(matchId: string): void {
    const buffer = this.pendingByMatch.get(matchId);
    if (!buffer || buffer.size === 0) {
      return;
    }

    let nextSeq = (this.lastPublishedSeqByMatch.get(matchId) ?? 0) + 1;
    while (buffer.has(nextSeq)) {
      const nextEvent = buffer.get(nextSeq)!;
      buffer.delete(nextSeq);
      this.emitAndAdvance(nextEvent);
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
