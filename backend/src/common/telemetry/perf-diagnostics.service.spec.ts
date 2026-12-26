import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import { PerfDiagnosticsService } from './perf-diagnostics.service';

function makeConfig(overrides: Record<string, unknown> = {}) {
  return {
    get: jest.fn((key: string) => {
      if (key === 'app') {
        return {
          perfLogEnabled: true,
          perfSlowThresholdMs: 250,
          perfSampleEvery: 10,
          ...overrides,
        };
      }
      return undefined;
    }),
  } as unknown as ConfigService;
}

describe('PerfDiagnosticsService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('logs only slow or sampled events with safe server-scoped metadata', () => {
    const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});

    const svc = new PerfDiagnosticsService(makeConfig());
    svc.onModuleInit();

    svc.recordDelivery({
      matchId: 'demo',
      cycleNumber: 1,
      inningsNumber: 1,
      seq: 1,
      tickMs: 20,
      lockMs: 2,
      txMs: 18,
      ballInsertMs: 4,
      settlementMs: 0,
      commitToBroadcastMs: 1,
      cacheHit: true,
      dbQueryCount: 8,
      overCompleted: false,
      inningsCompleted: false,
    });
    expect(logSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();

    // Slow delivery always emits warning
    svc.recordDelivery({
      matchId: 'demo',
      cycleNumber: 1,
      inningsNumber: 1,
      seq: 2,
      tickMs: 320,
      lockMs: 15,
      txMs: 310,
      ballInsertMs: 12,
      settlementMs: 45,
      commitToBroadcastMs: 2,
      cacheHit: true,
      dbQueryCount: 12,
      overCompleted: true,
      inningsCompleted: false,
    });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.parse(warnSpy.mock.calls[0][0] as string) as Record<string, unknown>;
    expect(logged.event).toBe('perf.delivery');
    expect(logged.scope).toBe('server_pipeline');
    expect(logged.slow).toBe(true);
    expect(logged.password).toBeUndefined();
    expect(logged.token).toBeUndefined();

    // Broadcast explicitly marks server-side dispatch scope
    svc.recordWsBroadcast({
      matchId: 'demo',
      seq: 2,
      recipients: 50,
      serializeMs: 0.4,
      broadcastLoopMs: 65,
    });
    const wsPayload = JSON.parse(warnSpy.mock.calls[1][0] as string) as Record<string, unknown>;
    expect(wsPayload.scope).toBe('server_broadcast_dispatch_only');

    svc.onModuleDestroy();
  });

  it('emits nothing when perf logging is disabled', () => {
    const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});

    const svc = new PerfDiagnosticsService(makeConfig({ perfLogEnabled: false }));
    svc.onModuleInit();
    svc.recordDelivery({
      matchId: 'demo',
      cycleNumber: 1,
      inningsNumber: 1,
      seq: 1,
      tickMs: 999,
      lockMs: 100,
      txMs: 900,
      ballInsertMs: 50,
      settlementMs: 0,
      commitToBroadcastMs: 5,
      cacheHit: false,
      dbQueryCount: 12,
      overCompleted: false,
      inningsCompleted: false,
    });
    expect(logSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
    svc.onModuleDestroy();
  });
});
