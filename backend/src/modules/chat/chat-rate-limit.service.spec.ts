import {
  CHAT_RATE_LIMIT_MAX_ATTEMPTS,
  CHAT_RATE_LIMIT_WINDOW_MS,
  ChatRateLimitService,
} from './chat-rate-limit.service';

describe('ChatRateLimitService', () => {
  let service: ChatRateLimitService;

  beforeEach(() => {
    service = new ChatRateLimitService();
  });

  it('allows first 5 attempts and rejects 6th within rolling 10-second window', () => {
    const t0 = 1_000_000;
    for (let i = 0; i < CHAT_RATE_LIMIT_MAX_ATTEMPTS; i += 1) {
      expect(service.consume('user-1', t0 + i * 500)).toStrictEqual({
        allowed: true,
        retryAfterSeconds: 0,
      });
    }

    const sixth = service.consume('user-1', t0 + 3000);
    expect(sixth.allowed).toBe(false);
    expect(sixth.retryAfterSeconds).toBe(7);

    // Still rejected just before oldest timestamp expires
    expect(service.consume('user-1', t0 + CHAT_RATE_LIMIT_WINDOW_MS - 1).allowed).toBe(false);

    // Allowed again right at window expiry (rolling boundary)
    expect(service.consume('user-1', t0 + CHAT_RATE_LIMIT_WINDOW_MS).allowed).toBe(true);
  });

  it('isolates different users independently', () => {
    const t0 = 2_000_000;
    for (let i = 0; i < 5; i += 1) {
      expect(service.consume('user-a', t0).allowed).toBe(true);
    }
    expect(service.consume('user-a', t0).allowed).toBe(false);
    expect(service.consume('user-b', t0).allowed).toBe(true);
  });

  it('handles synchronous concurrent attempts atomically without exceeding limit', () => {
    const t0 = 3_000_000;
    const decisions = Array.from({ length: 10 }, () => service.consume('race-user', t0));
    expect(decisions.filter((d) => d.allowed)).toHaveLength(5);
    expect(decisions.filter((d) => !d.allowed)).toHaveLength(5);
  });

  it('cleans up expired user entries to prevent unbounded memory growth', () => {
    const t0 = 4_000_000;
    service.consume('stale-user', t0);
    service.consume('fresh-user', t0 + 9_000);
    expect(service.getTrackedUserCount()).toBe(2);

    service.cleanupExpired(t0 + CHAT_RATE_LIMIT_WINDOW_MS + 1);
    expect(service.getTrackedUserCount()).toBe(1);
  });
});
