import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IntervalHistogram, monitorEventLoopDelay, performance } from 'perf_hooks';
import { AppConfig } from '../../config/app.config';

export interface DeliveryPerfMetrics {
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  seq: number;
  tickMs: number;
  lockMs: number;
  txMs: number;
  ballInsertMs: number;
  settlementMs: number;
  commitToBroadcastMs: number;
  cacheHit: boolean;
  dbQueryCount: number;
  overCompleted: boolean;
  inningsCompleted: boolean;
}

export interface WsBroadcastPerfMetrics {
  matchId: string;
  seq: number;
  recipients: number;
  serializeMs: number;
  broadcastLoopMs: number;
}

export interface WsUpgradePerfMetrics {
  matchId: string;
  statusCode: number;
  upgradeValidateMs: number;
  dbCheckMs: number;
  replayQueryMs?: number;
  handoffMs?: number;
  replayedCount?: number;
}

/**
 * Lightweight, sampled / threshold-based structured performance diagnostics.
 *
 * - Uses monotonic timers (`perf_hooks.performance.now()`) and event-loop delay histogram.
 * - Never executes database queries.
 * - Never logs credentials, tokens, database URLs, AI keys, or user chat text.
 * - Distinguishes server-side dispatch duration from client receipt latency.
 */
@Injectable()
export class PerfDiagnosticsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PerfDiagnosticsService.name);
  private eventLoopHistogram: IntervalHistogram | null = null;
  private deliverySampleCounter = 0;
  private broadcastSampleCounter = 0;
  private upgradeSampleCounter = 0;

  constructor(private readonly configService: ConfigService) {}

  onModuleInit(): void {
    const appCfg = this.getAppConfig();
    if (!appCfg?.perfLogEnabled) {
      return;
    }
    this.eventLoopHistogram = monitorEventLoopDelay({ resolution: 20 });
    this.eventLoopHistogram.enable();
  }

  onModuleDestroy(): void {
    if (this.eventLoopHistogram) {
      this.eventLoopHistogram.disable();
      this.eventLoopHistogram = null;
    }
  }

  now(): number {
    return performance.now();
  }

  recordDelivery(metrics: DeliveryPerfMetrics): void {
    const appCfg = this.getAppConfig();
    if (!appCfg?.perfLogEnabled) return;

    this.deliverySampleCounter += 1;
    const isSlow = metrics.txMs >= appCfg.perfSlowThresholdMs || metrics.tickMs >= appCfg.perfSlowThresholdMs;
    const isSampled =
      appCfg.perfSampleEvery > 0 && this.deliverySampleCounter % appCfg.perfSampleEvery === 0;

    if (!isSlow && !isSampled) {
      return;
    }

    const payload = {
      event: 'perf.delivery',
      scope: 'server_pipeline',
      slow: isSlow,
      matchId: metrics.matchId,
      cycleNumber: metrics.cycleNumber,
      inningsNumber: metrics.inningsNumber,
      seq: metrics.seq,
      tickMs: round2(metrics.tickMs),
      lockMs: round2(metrics.lockMs),
      txMs: round2(metrics.txMs),
      ballInsertMs: round2(metrics.ballInsertMs),
      settlementMs: round2(metrics.settlementMs),
      commitToBroadcastMs: round2(metrics.commitToBroadcastMs),
      cacheHit: metrics.cacheHit,
      dbQueryCount: metrics.dbQueryCount,
      overCompleted: metrics.overCompleted,
      inningsCompleted: metrics.inningsCompleted,
      eventLoopP99Ms: this.readEventLoopP99Ms(),
    };

    if (isSlow) {
      this.logger.warn(JSON.stringify(payload));
    } else {
      this.logger.log(JSON.stringify(payload));
    }
  }

  recordWsBroadcast(metrics: WsBroadcastPerfMetrics): void {
    const appCfg = this.getAppConfig();
    if (!appCfg?.perfLogEnabled) return;

    this.broadcastSampleCounter += 1;
    const isSlow = metrics.broadcastLoopMs >= Math.min(50, appCfg.perfSlowThresholdMs);
    const isSampled =
      appCfg.perfSampleEvery > 0 && this.broadcastSampleCounter % appCfg.perfSampleEvery === 0;

    if (!isSlow && !isSampled) {
      return;
    }

    const payload = {
      event: 'perf.ws_broadcast',
      scope: 'server_broadcast_dispatch_only',
      slow: isSlow,
      matchId: metrics.matchId,
      seq: metrics.seq,
      recipients: metrics.recipients,
      serializeMs: round2(metrics.serializeMs),
      broadcastLoopMs: round2(metrics.broadcastLoopMs),
      eventLoopP99Ms: this.readEventLoopP99Ms(),
    };

    if (isSlow) {
      this.logger.warn(JSON.stringify(payload));
    } else {
      this.logger.log(JSON.stringify(payload));
    }
  }

  recordWsUpgrade(metrics: WsUpgradePerfMetrics): void {
    const appCfg = this.getAppConfig();
    if (!appCfg?.perfLogEnabled) return;

    this.upgradeSampleCounter += 1;
    const totalMs =
      metrics.upgradeValidateMs + metrics.dbCheckMs + (metrics.handoffMs ?? 0);
    const isSlow = totalMs >= appCfg.perfSlowThresholdMs || metrics.statusCode >= 500;
    const isSampled =
      appCfg.perfSampleEvery > 0 && this.upgradeSampleCounter % appCfg.perfSampleEvery === 0;

    if (!isSlow && !isSampled) {
      return;
    }

    const payload = {
      event: 'perf.ws_upgrade',
      scope: 'server_upgrade',
      slow: isSlow,
      matchId: metrics.matchId,
      statusCode: metrics.statusCode,
      upgradeValidateMs: round2(metrics.upgradeValidateMs),
      dbCheckMs: round2(metrics.dbCheckMs),
      ...(metrics.replayQueryMs !== undefined
        ? { replayQueryMs: round2(metrics.replayQueryMs) }
        : {}),
      ...(metrics.handoffMs !== undefined
        ? { handoffMs: round2(metrics.handoffMs) }
        : {}),
      ...(metrics.replayedCount !== undefined
        ? { replayedCount: metrics.replayedCount }
        : {}),
      eventLoopP99Ms: this.readEventLoopP99Ms(),
    };

    if (isSlow) {
      this.logger.warn(JSON.stringify(payload));
    } else {
      this.logger.log(JSON.stringify(payload));
    }
  }

  private readEventLoopP99Ms(): number | null {
    if (!this.eventLoopHistogram) return null;
    // percentile() returns nanoseconds
    const p99Ms = round2(this.eventLoopHistogram.percentile(99) / 1e6);
    this.eventLoopHistogram.reset();
    return p99Ms;
  }

  private getAppConfig(): AppConfig | undefined {
    return this.configService.get<AppConfig>('app');
  }
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
