import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import aiConfig from '../../config/ai.config';
import { AiQuotaService, getPacificUsageDate } from './ai-quota.service';

describe('AiQuotaService (unit)', () => {
  it('exposes the approved P13.2 default quota allocation totaling 450 with minute reserve', () => {
    const cfg = aiConfig();
    expect(cfg.dailyCommentaryBudget).toBe(180);
    expect(cfg.dailyChatModerationBudget).toBe(110);
    expect(cfg.dailyMatchQaBudget).toBe(90);
    expect(cfg.dailyInningsSummaryBudget).toBe(30);
    expect(cfg.dailyPlayerAnalysisBudget).toBe(15);
    expect(cfg.dailyRetryReserve).toBe(25);
    expect(
      cfg.dailyCommentaryBudget +
        cfg.dailyChatModerationBudget +
        cfg.dailyMatchQaBudget +
        cfg.dailyInningsSummaryBudget +
        cfg.dailyPlayerAnalysisBudget +
        cfg.dailyRetryReserve,
    ).toBe(450);
    expect(cfg.dailyTotalBudget).toBe(450);
    expect(cfg.minuteTotalBudget).toBe(12);
  });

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
        dailyCommentaryBudget: 180,
        dailyChatModerationBudget: 110,
        dailyMatchQaBudget: 90,
        dailyInningsSummaryBudget: 30,
        dailyPlayerAnalysisBudget: 15,
        dailyRetryReserve: 25,
        quotaCooldownMs: 5000,
      }),
    } as unknown as ConfigService;

    const service = new AiQuotaService(dataSource, configService);
    const base = new Date('2026-12-25T15:00:00.000Z');

    const first = await service.tryReserve('BALL_COMMENTARY', false, base);
    expect(first.allowed).toBe(true);

    // Second background attempt (commentary OR innings summary) is blocked by interactive reserve
    const secondCommentary = await service.tryReserve('BALL_COMMENTARY', false, base);
    expect(secondCommentary).toEqual({ allowed: false, reason: 'MINUTE_LIMIT' });

    const summaryBlocked = await service.tryReserve('INNINGS_SUMMARY', false, base);
    expect(summaryBlocked).toEqual({ allowed: false, reason: 'MINUTE_LIMIT' });

    const playerAnalysisBlocked = await service.tryReserve('PLAYER_ANALYSIS', false, base);
    expect(playerAnalysisBlocked).toEqual({ allowed: false, reason: 'MINUTE_LIMIT' });

    // Interactive Q&A / moderation can still use the reserved slots
    const qa = await service.tryReserve('MATCH_QA', false, base);
    expect(qa.allowed).toBe(true);

    // Cooldown blocks everything until expiry
    service.triggerCooldown(base.getTime());
    const duringCooldown = await service.tryReserve('CHAT_MODERATION', false, base);
    expect(duringCooldown).toEqual({ allowed: false, reason: 'COOLDOWN' });
  });

  it('routes retries to RETRY_RESERVE and releases minute slot on DAILY_TOTAL_LIMIT rollback', async () => {
    const queryCalls: Array<{ sql: string; params: unknown[] }> = [];
    const dataSource = {
      transaction: jest.fn(async (cb: (m: { query: jest.Mock }) => Promise<unknown>) => {
        const fakeManager = {
          query: jest.fn((sql: string, params: unknown[]) => {
            queryCalls.push({ sql, params });
            if (sql.includes('INSERT')) return Promise.resolve([]);
            if (params[1] === 'RETRY_RESERVE') return Promise.resolve([{ used_count: 1 }]);
            // Simulate TOTAL cap exceeded so transaction rolls back
            return Promise.resolve([]);
          }),
        };
        return cb(fakeManager);
      }),
    } as unknown as DataSource;

    const configService = {
      getOrThrow: jest.fn().mockReturnValue({
        dailyTotalBudget: 1,
        minuteTotalBudget: 2,
        dailyCommentaryBudget: 180,
        dailyChatModerationBudget: 110,
        dailyMatchQaBudget: 90,
        dailyInningsSummaryBudget: 30,
        dailyPlayerAnalysisBudget: 15,
        dailyRetryReserve: 25,
        quotaCooldownMs: 5000,
      }),
    } as unknown as ConfigService;

    const service = new AiQuotaService(dataSource, configService);
    const base = new Date('2026-12-25T16:00:00.000Z');
    const res = await service.tryReserve('INNINGS_SUMMARY', true, base);
    expect(res).toEqual({ allowed: false, reason: 'DAILY_TOTAL_LIMIT', usageDate: '2026-12-25' });
    expect(queryCalls.some((c) => c.params[1] === 'RETRY_RESERVE' && c.params[2] === 25)).toBe(
      true,
    );
  });
});
