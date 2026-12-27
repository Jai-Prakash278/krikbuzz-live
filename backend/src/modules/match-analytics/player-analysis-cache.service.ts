import { Injectable } from '@nestjs/common';
import {
  InningsScope,
  PlayerAnalysisContent,
  PlayerAnalysisSource,
  PlayerStatsSnapshot,
} from './player-analysis.types';
import { PLAYER_ANALYSIS_PROMPT_VERSION } from './player-analysis.prompt';

export interface CachedPlayerAnalysis {
  matchId: string;
  cycleNumber: number;
  inningsScope: InningsScope;
  asOfSeq: number;
  source: PlayerAnalysisSource;
  stats: PlayerStatsSnapshot;
  analysis: PlayerAnalysisContent;
}

interface CacheEntry {
  value: CachedPlayerAnalysis;
  expiresAtMs: number;
}

export const PLAYER_ANALYSIS_CACHE_MAX_ENTRIES = 200;
export const PLAYER_ANALYSIS_CACHE_TTL_MS = 5 * 60_000;

export function buildPlayerAnalysisCacheKey(
  matchId: string,
  cycleNumber: number,
  inningsScope: InningsScope,
  playerId: string,
  asOfSeq: number,
  promptVersion: string = PLAYER_ANALYSIS_PROMPT_VERSION,
): string {
  return `${matchId}|${cycleNumber}|${inningsScope}|${playerId}|${asOfSeq}|${promptVersion}`;
}

/**
 * Bounded FIFO in-memory snapshot cache for player analysis results.
 *
 * - Keyed by exact immutable snapshot identity (`matchId`, `cycleNumber`, `inningsScope`,
 *   `playerId`, `asOfSeq`, `promptVersion`).
 * - Stores NO user-specific private data (shared across authenticated callers).
 * - Only stable results (successful AI or immutable insufficient-data responses) are cached;
 *   transient provider/quota failures are NOT cached so future calls recover immediately.
 */
@Injectable()
export class PlayerAnalysisCacheService {
  private readonly entries = new Map<string, CacheEntry>();

  get(key: string, nowMs: number = Date.now()): CachedPlayerAnalysis | null {
    const entry = this.entries.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAtMs <= nowMs) {
      this.entries.delete(key);
      return null;
    }
    return entry.value;
  }

  set(
    key: string,
    value: CachedPlayerAnalysis,
    ttlMs: number = PLAYER_ANALYSIS_CACHE_TTL_MS,
    nowMs: number = Date.now(),
  ): void {
    if (ttlMs <= 0) {
      return;
    }

    // Prune expired entries opportunistically before evicting live entries
    if (!this.entries.has(key) && this.entries.size >= PLAYER_ANALYSIS_CACHE_MAX_ENTRIES) {
      this.pruneExpired(nowMs);
    }

    if (!this.entries.has(key) && this.entries.size >= PLAYER_ANALYSIS_CACHE_MAX_ENTRIES) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }

    this.entries.set(key, {
      value,
      expiresAtMs: nowMs + ttlMs,
    });
  }

  pruneExpired(nowMs: number = Date.now()): void {
    for (const [key, entry] of this.entries.entries()) {
      if (entry.expiresAtMs <= nowMs) {
        this.entries.delete(key);
      }
    }
  }

  size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }
}
