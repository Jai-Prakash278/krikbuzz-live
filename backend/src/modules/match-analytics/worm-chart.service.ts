import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Ball } from '../matches/entities/ball.entity';
import { Innings } from '../matches/entities/innings.entity';
import { Match } from '../matches/entities/match.entity';
import { MatchMetadataCacheService } from '../simulator/match-metadata-cache.service';
import { WormChartResponseDto } from './dto/worm-chart.dto';
import {
  buildWormChartResponse,
  WormBallFact,
  WormInningsMeta,
} from './worm-chart.builder';

/**
 * Serves snapshot-consistent, read-only Worm Chart series for live and historical cycles.
 *
 * Snapshot & performance guarantees:
 * - Resolves requested `cycleNumber` once (never re-reads mutable `match.currentCycle`).
 * - Executes innings metadata and ball reads inside a single read-only `REPEATABLE READ`
 *   transaction (zero `FOR UPDATE` locks, zero writes, exact cross-query MVCC consistency).
 * - Uses existing `IDX_balls_over_lookup` index scoped to `(match_id, cycle_number)`.
 * - Resolves player and team short names via `MatchMetadataCacheService` (zero SQL JOINs, zero N+1).
 * - Zero AI requests, zero background workers, zero new database tables.
 */
@Injectable()
export class WormChartService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly metadataCache: MatchMetadataCacheService,
    @InjectRepository(Match)
    private readonly matchRepository: Repository<Match>,
  ) {}

  async getWormChart(
    matchId: string,
    requestedCycle?: number,
  ): Promise<WormChartResponseDto> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
      select: {
        id: true,
        teamAId: true,
        teamBId: true,
        currentCycle: true,
        maxOvers: true,
      },
    });
    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const cycleNumber = requestedCycle ?? Number(match.currentCycle);

    const { metadata } = await this.metadataCache.getOrLoad(
      this.dataSource.manager,
      match.id,
      match.teamAId,
      match.teamBId,
    );

    const teamShortById = new Map<string, string>([
      [metadata.teamA.id, metadata.teamA.shortName],
      [metadata.teamB.id, metadata.teamB.shortName],
    ]);
    const playerNameById = new Map<string, string>();
    for (const [id, player] of metadata.playerById.entries()) {
      playerNameById.set(id, player.name);
    }

    // Single read-only REPEATABLE READ snapshot prevents mixing innings metadata
    // from one sequence boundary with ball rows from another, with zero row locks.
    const { inningsRows, balls } = await this.dataSource.transaction(
      'REPEATABLE READ',
      async (manager) => {
        await manager.query('SET TRANSACTION READ ONLY');

        const rawInnings = await manager.getRepository(Innings).find({
          where: { matchId: match.id, cycleNumber },
          select: {
            inningsNumber: true,
            battingTeamId: true,
            status: true,
            targetRuns: true,
            totalRuns: true,
            wickets: true,
            legalBalls: true,
          },
          order: { inningsNumber: 'ASC' },
        });

        if (rawInnings.length === 0) {
          return { inningsRows: [] as WormInningsMeta[], balls: [] as WormBallFact[] };
        }

        const rawBalls = await manager
          .getRepository(Ball)
          .createQueryBuilder('b')
          .select([
            'b.seq',
            'b.inningsNumber',
            'b.batterId',
            'b.bowlerId',
            'b.outcome',
            'b.isLegal',
            'b.isWicket',
            'b.scoreAfter',
            'b.wicketsAfter',
            'b.legalBallsAfter',
          ])
          .where('b.match_id = :matchId', { matchId: match.id })
          .andWhere('b.cycle_number = :cycleNumber', { cycleNumber })
          .orderBy('b.seq', 'ASC')
          .getMany();

        const mappedInnings: WormInningsMeta[] = rawInnings.map((i) => ({
          inningsNumber: Number(i.inningsNumber),
          battingTeamId: i.battingTeamId,
          battingTeamShortName: teamShortById.get(i.battingTeamId) ?? 'UNK',
          status: i.status,
          targetRuns: i.targetRuns !== null ? Number(i.targetRuns) : null,
          totalRuns: Number(i.totalRuns),
          wickets: Number(i.wickets),
          legalBalls: Number(i.legalBalls),
        }));

        const mappedBalls: WormBallFact[] = rawBalls.map((b) => ({
          seq: Number(b.seq),
          inningsNumber: Number(b.inningsNumber),
          batterId: b.batterId,
          bowlerId: b.bowlerId,
          outcome: b.outcome,
          isLegal: b.isLegal,
          isWicket: b.isWicket,
          scoreAfter: Number(b.scoreAfter),
          wicketsAfter: Number(b.wicketsAfter),
          legalBallsAfter: Number(b.legalBallsAfter),
        }));

        return { inningsRows: mappedInnings, balls: mappedBalls };
      },
    );

    if (inningsRows.length === 0) {
      throw new NotFoundException(
        `Cycle ${cycleNumber} not found for match '${matchId}'`,
      );
    }

    return buildWormChartResponse({
      matchId: match.id,
      cycleNumber,
      maxOvers: Number(match.maxOvers),
      inningsRows,
      balls,
      playerNameById,
    });
  }
}
