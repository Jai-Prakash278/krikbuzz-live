import { Injectable } from '@nestjs/common';

export interface PlayerAnalysisRateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
  saturated?: boolean;
}

export const PLAYER_ANALYSIS_RATE_LIMIT_MAX_ATTEMPTS = 3;
export const PLAYER_ANALYSIS_RATE_LIMIT_WINDOW_MS = 60_000;
export const PLAYER_ANALYSIS_RATE_LIMIT_MAX_USERS = 2000;
const CLEANUP_INTERVAL_OPS = 200;

/**
 * Atomic synchronous in-memory rolling-window rate limiter for AI player analysis.
 * Limit: 3 requests per 60 seconds per authenticated userId across all players and matches.
 *
 * Security invariant: active restriction records are NEVER evicted under saturation.
 * If MAX_USERS active users are tracked, expired entries are pruned first; if still full,
 * new untracked users are safely rejected (`saturated: true`) with a Retry-After hint.
 * Single-instance only (consistent with the zero-cost deployment architecture).
 */
@Injectable()
export class PlayerAnalysisRateLimitService {
  private readonly timestampsByUser = new Map<string, number[]>();
  private opCount = 0;

  consume(
    userId: string,
    nowMs: number = Date.now(),
    maxAttempts: number = PLAYER_ANALYSIS_RATE_LIMIT_MAX_ATTEMPTS,
    windowMs: number = PLAYER_ANALYSIS_RATE_LIMIT_WINDOW_MS,
  ): PlayerAnalysisRateLimitDecision {
    this.opCount += 1;
    if (this.opCount >= CLEANUP_INTERVAL_OPS) {
      this.opCount = 0;
      this.cleanupExpired(nowMs, windowMs);
    }

    const cutoff = nowMs - windowMs;
    const isTracked = this.timestampsByUser.has(userId);
    const existing = this.timestampsByUser.get(userId) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    // If user is already tracked and all prior timestamps expired, drop stale entry before capacity check
    if (isTracked && active.length === 0) {
      this.timestampsByUser.delete(userId);
    }

    if (active.length >= maxAttempts) {
      const oldestActive = active[0];
      const remainingMs = Math.max(1, oldestActive + windowMs - nowMs);
      this.timestampsByUser.set(userId, active);
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil(remainingMs / 1000),
      };
    }

    if (
      !this.timestampsByUser.has(userId) &&
      this.timestampsByUser.size >= PLAYER_ANALYSIS_RATE_LIMIT_MAX_USERS
    ) {
      this.cleanupExpired(nowMs, windowMs);
      if (this.timestampsByUser.size >= PLAYER_ANALYSIS_RATE_LIMIT_MAX_USERS) {
        return {
          allowed: false,
          retryAfterSeconds: this.computeNextSlotRetrySeconds(nowMs, windowMs),
          saturated: true,
        };
      }
    }

    active.push(nowMs);
    this.timestampsByUser.set(userId, active);
    return {
      allowed: true,
      retryAfterSeconds: 0,
    };
  }

  private computeNextSlotRetrySeconds(nowMs: number, windowMs: number): number {
    let earliestExpiry = nowMs + windowMs;
    for (const timestamps of this.timestampsByUser.values()) {
      const oldest = timestamps[0];
      if (oldest !== undefined) {
        const exp = oldest + windowMs;
        if (exp < earliestExpiry) earliestExpiry = exp;
      }
    }
    return Math.max(1, Math.ceil((earliestExpiry - nowMs) / 1000));
  }

  cleanupExpired(
    nowMs: number = Date.now(),
    windowMs: number = PLAYER_ANALYSIS_RATE_LIMIT_WINDOW_MS,
  ): void {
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

  size(): number {
    return this.timestampsByUser.size;
  }

  resetAll(): void {
    this.timestampsByUser.clear();
    this.opCount = 0;
  }
}
