import { Injectable } from '@nestjs/common';

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

export const CHAT_RATE_LIMIT_MAX_ATTEMPTS = 5;
export const CHAT_RATE_LIMIT_WINDOW_MS = 10_000;
const CLEANUP_INTERVAL_OPS = 200;

/**
 * Atomic synchronous in-memory rolling-window rate limiter keyed by authenticated userId.
 *
 * Single-instance limitation: rate-limit state resets on process restart.
 * Multi-instance horizontal deployments must replace this with shared storage (e.g. Redis).
 */
@Injectable()
export class ChatRateLimitService {
  private readonly timestampsByUser = new Map<string, number[]>();
  private opCount = 0;

  consume(
    userId: string,
    nowMs: number = Date.now(),
    maxAttempts: number = CHAT_RATE_LIMIT_MAX_ATTEMPTS,
    windowMs: number = CHAT_RATE_LIMIT_WINDOW_MS,
  ): RateLimitDecision {
    this.opCount += 1;
    if (this.opCount >= CLEANUP_INTERVAL_OPS) {
      this.opCount = 0;
      this.cleanupExpired(nowMs, windowMs);
    }

    const cutoff = nowMs - windowMs;
    const existing = this.timestampsByUser.get(userId) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= maxAttempts) {
      const oldestActive = active[0];
      const remainingMs = Math.max(1, oldestActive + windowMs - nowMs);
      this.timestampsByUser.set(userId, active);
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil(remainingMs / 1000),
      };
    }

    active.push(nowMs);
    this.timestampsByUser.set(userId, active);
    return {
      allowed: true,
      retryAfterSeconds: 0,
    };
  }

  cleanupExpired(nowMs: number = Date.now(), windowMs: number = CHAT_RATE_LIMIT_WINDOW_MS): void {
    const cutoff = nowMs - windowMs;
    for (const [userId, timestamps] of this.timestampsByUser.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        this.timestampsByUser.delete(userId);
      } else {
        this.timestampsByUser.set(userId, active);
      }
    }
  }

  getTrackedUserCount(): number {
    return this.timestampsByUser.size;
  }

  resetAll(): void {
    this.timestampsByUser.clear();
    this.opCount = 0;
  }
}
