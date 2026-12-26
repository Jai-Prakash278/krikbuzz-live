import { EntityManager } from 'typeorm';
import { Player } from '../matches/entities/player.entity';
import { Team } from '../matches/entities/team.entity';
import { PlayerRole } from '../matches/enums/match.enums';
import {
  MAX_CACHED_MATCH_METADATA,
  MatchMetadataCacheService,
} from './match-metadata-cache.service';

function makeTeam(id: string, name: string, shortName: string): Team {
  const t = new Team();
  t.id = id;
  t.name = name;
  t.shortName = shortName;
  return t;
}

function makePlayers(teamId: string, count: number): Player[] {
  return Array.from({ length: count }, (_, idx) => {
    const p = new Player();
    p.id = `${teamId}-p${idx + 1}`;
    p.teamId = teamId;
    p.name = `Player ${idx + 1}`;
    p.role = PlayerRole.BATTER;
    p.battingOrder = idx + 1;
    return p;
  });
}

function makeMockManager(handlers: {
  findTeam: (id: string) => Promise<Team>;
  findPlayers: (teamId: string) => Promise<Player[]>;
}) {
  const teamRepo = {
    findOneByOrFail: jest.fn(({ id }: { id: string }) => handlers.findTeam(id)),
  };
  const playerRepo = {
    find: jest.fn(({ where }: { where: { teamId: string } }) =>
      handlers.findPlayers(where.teamId),
    ),
  };
  const manager = {
    getRepository: jest.fn((entity: unknown) => {
      if (entity === Team) return teamRepo;
      if (entity === Player) return playerRepo;
      throw new Error('Unexpected entity');
    }),
  } as unknown as EntityManager;

  return { manager, teamRepo, playerRepo };
}

describe('MatchMetadataCacheService', () => {
  it('loads once, caches hit with zero DB queries, and coalesces concurrent cold loads', async () => {
    const cache = new MatchMetadataCacheService();
    const teamA = makeTeam('ta', 'India', 'IND');
    const teamB = makeTeam('tb', 'Australia', 'AUS');

    let teamCalls = 0;
    const { manager } = makeMockManager({
      findTeam: async (id) => {
        teamCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return id === 'ta' ? teamA : teamB;
      },
      findPlayers: (teamId) => Promise.resolve(makePlayers(teamId, 11)),
    });

    const concurrent = await Promise.all([
      cache.getOrLoad(manager, 'demo', 'ta', 'tb'),
      cache.getOrLoad(manager, 'demo', 'ta', 'tb'),
      cache.getOrLoad(manager, 'demo', 'ta', 'tb'),
    ]);

    expect(teamCalls).toBe(2); // coalesced: only 1 load for Team A + Team B
    expect(concurrent.filter((r) => r.dbQueriesExecuted === 4)).toHaveLength(1);
    expect(concurrent[0].metadata.playerById.size).toBe(22);

    const hit = await cache.getOrLoad(manager, 'demo', 'ta', 'tb');
    expect(hit.cacheHit).toBe(true);
    expect(hit.dbQueriesExecuted).toBe(0);
    expect(teamCalls).toBe(2);
  });

  it('isolates matches, reloads if team IDs change, and never caches incomplete or failed loads', async () => {
    const cache = new MatchMetadataCacheService();
    const { manager: badManager } = makeMockManager({
      findTeam: (id) => Promise.resolve(makeTeam(id, `Team ${id}`, id.toUpperCase())),
      findPlayers: (teamId) => Promise.resolve(makePlayers(teamId, 1)), // incomplete (< 2)
    });

    await expect(
      cache.getOrLoad(badManager, 'broken', 'ta', 'tb'),
    ).rejects.toThrow(/Incomplete squad metadata/i);
    expect(cache.size()).toBe(0);

    const { manager: okManager, teamRepo } = makeMockManager({
      findTeam: (id) => Promise.resolve(makeTeam(id, `Team ${id}`, id.toUpperCase())),
      findPlayers: (teamId) => Promise.resolve(makePlayers(teamId, 11)),
    });

    await cache.getOrLoad(okManager, 'm1', 't1', 't2');
    await cache.getOrLoad(okManager, 'm2', 't3', 't4');
    expect(cache.size()).toBe(2);
    expect(teamRepo.findOneByOrFail).toHaveBeenCalledTimes(4);

    // Changing team ID for m1 forces fresh reload
    await cache.getOrLoad(okManager, 'm1', 't1', 't9');
    expect(teamRepo.findOneByOrFail).toHaveBeenCalledTimes(6);

    // Verify bounded capacity evicts oldest entries
    for (let i = 0; i < MAX_CACHED_MATCH_METADATA + 5; i += 1) {
      await cache.getOrLoad(okManager, `match-${i}`, 'ta', 'tb');
    }
    expect(cache.size()).toBe(MAX_CACHED_MATCH_METADATA);
  });
});
