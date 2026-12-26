import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Player } from '../matches/entities/player.entity';
import { Team } from '../matches/entities/team.entity';

export interface CachedMatchMetadata {
  matchId: string;
  teamA: Team;
  teamB: Team;
  squadA: Player[];
  squadB: Player[];
  playerById: ReadonlyMap<string, Player>;
}

export interface MatchMetadataLookupResult {
  metadata: CachedMatchMetadata;
  cacheHit: boolean;
  dbQueriesExecuted: number;
}

export const MAX_CACHED_MATCH_METADATA = 32;

/**
 * Bounded in-memory cache for immutable match metadata (teams & squads only).
 *
 * Safety guarantees:
 * - Caches ONLY immutable team/squad definitions, never live scores, wickets,
 *   innings state, prediction windows, or sequence counters.
 * - Keyed by `matchId` and verified against `teamAId`/`teamBId` to prevent
 *   cross-match or stale-reference contamination.
 * - Coalesces concurrent cold-cache loads per `matchId`.
 * - Never caches failed or incomplete database results.
 * - Bounded FIFO capacity avoids unbounded memory growth.
 */
@Injectable()
export class MatchMetadataCacheService {
  private readonly cache = new Map<string, CachedMatchMetadata>();
  private readonly inFlight = new Map<string, Promise<CachedMatchMetadata>>();

  async getOrLoad(
    manager: EntityManager,
    matchId: string,
    teamAId: string,
    teamBId: string,
  ): Promise<MatchMetadataLookupResult> {
    const existing = this.cache.get(matchId);
    if (
      existing &&
      existing.teamA.id === teamAId &&
      existing.teamB.id === teamBId
    ) {
      return {
        metadata: existing,
        cacheHit: true,
        dbQueriesExecuted: 0,
      };
    }

    // Team IDs changed for this matchId — drop stale entry before loading
    if (existing) {
      this.cache.delete(matchId);
    }

    let pending = this.inFlight.get(matchId);
    const joinedInFlight = Boolean(pending);
    if (!pending) {
      pending = this.loadFromDb(manager, matchId, teamAId, teamBId).finally(() => {
        this.inFlight.delete(matchId);
      });
      this.inFlight.set(matchId, pending);
    }

    const metadata = await pending;
    return {
      metadata,
      cacheHit: joinedInFlight,
      dbQueriesExecuted: joinedInFlight ? 0 : 4,
    };
  }

  invalidate(matchId: string): void {
    this.cache.delete(matchId);
    this.inFlight.delete(matchId);
  }

  clear(): void {
    this.cache.clear();
    this.inFlight.clear();
  }

  size(): number {
    return this.cache.size;
  }

  private async loadFromDb(
    manager: EntityManager,
    matchId: string,
    teamAId: string,
    teamBId: string,
  ): Promise<CachedMatchMetadata> {
    // Load sequentially on the transaction client (node-postgres serializes per client)
    const teamA = await manager.getRepository(Team).findOneByOrFail({ id: teamAId });
    const teamB = await manager.getRepository(Team).findOneByOrFail({ id: teamBId });
    const squadA = await manager.getRepository(Player).find({
      where: { teamId: teamA.id },
      order: { battingOrder: 'ASC' },
    });
    const squadB = await manager.getRepository(Player).find({
      where: { teamId: teamB.id },
      order: { battingOrder: 'ASC' },
    });

    if (squadA.length < 2 || squadB.length < 2) {
      throw new Error(
        `Incomplete squad metadata for match '${matchId}' (squadA=${squadA.length}, squadB=${squadB.length})`,
      );
    }

    const playerById = new Map<string, Player>();
    for (const p of squadA) {
      playerById.set(p.id, p);
    }
    for (const p of squadB) {
      playerById.set(p.id, p);
    }

    const entry: CachedMatchMetadata = {
      matchId,
      teamA,
      teamB,
      squadA,
      squadB,
      playerById,
    };

    if (!this.cache.has(matchId) && this.cache.size >= MAX_CACHED_MATCH_METADATA) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(matchId, entry);
    return entry;
  }
}
