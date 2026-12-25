import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { AiQuotaService, getPacificUsageDate } from './ai-quota.service';

describe('AiQuotaService (unit)', () => {
  it('computes Pacific usage date accurately across PST/PDT boundaries', () => {
    // 2026-01-15T07:59:59Z is 2026-01-14 23:59:59 PST (UTC-8)
    expect(getPacificUsageDate(new Date('2026-01-15T07:59:59.000Z'))).toBe('2026-01-14');
    // 2026-01-15T08:00:00Z is 2026-01-15 00:00:00 PST (UTC-8)
    expect(getPacificUsageDate(new Date('2026-01-15T08:00:00.000Z'))).toBe('2026-01-15');
    // 2026-07-15T06:59:59Z is 2026-07-14 23:59:59 PDT (UTC-7)
    expect(getPacificUsageDate(new Date('2026-07-15T06:59:59.000Z'))).toBe('2026-07-14');
    // 2026-07-15T07:00:00Z is 2026-07-15 00:00:00 PDT (UTC-7)
    expect(getPacificUsageDate(new Date('2026-07-15T07:00:00.000Z'))).toBe('2026-07-15');
  });

  it('enforces interactive minute reserve over BALL_COMMENTARY and honors cooldown', async () => {
    const fakeManager = {
      query: jest
        .fn()
        .mockResolvedValueOnce([]) // INSERT
        .mockResolvedValueOnce([{ used_count: 1 }]) // purpose UPDATE
        .mockResolvedValueOnce([{ used_count: 1 }]), // total UPDATE
    };
    const dataSource = {
      transaction: jest.fn(async (cb: (m: typeof fakeManager) => Promise<unknown>) => {
        fakeManager.query
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([{ used_count: 1 }])
          .mockResolvedValueOnce([{ used_count: 1 }]);
        return cb(fakeManager);
      }),
    } as unknown as DataSource;

    const configService = {
      getOrThrow: jest.fn().mockReturnValue({
        dailyTotalBudget: 100,
        minuteTotalBudget: 3, // commentary limited to 3 - 2 = 1/min; interactive gets up to 3/min
        dailyCommentaryBudget: 50,
        dailyChatModerationBudget: 30,
        dailyMatchQaBudget: 20,
        dailyRetryReserve: 10,
        quotaCooldownMs: 5000,
      }),
    } as unknown as ConfigService;

    const service = new AiQuotaService(dataSource, configService);
    const base = new Date('2026-12-25T15:00:00.000Z');

    const first = await service.tryReserve('BALL_COMMENTARY', false, base);
    expect(first.allowed).toBe(true);

    // Second commentary attempt in same minute is blocked by interactive reserve
    const secondCommentary = await service.tryReserve('BALL_COMMENTARY', false, base);
    expect(secondCommentary).toEqual({ allowed: false, reason: 'MINUTE_LIMIT' });

    // Interactive Q&A / moderation can still use the reserved slots
    const qa = await service.tryReserve('MATCH_QA', false, base);
    expect(qa.allowed).toBe(true);

    // Cooldown blocks everything until expiry
    service.triggerCooldown(base.getTime());
    const duringCooldown = await service.tryReserve('CHAT_MODERATION', false, base);
    expect(duringCooldown).toEqual({ allowed: false, reason: 'COOLDOWN' });
  });
});
