import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager } from 'typeorm';
import { SimulatorConfig } from '../../config/simulator.config';
import {
  DEMO_MATCH_ID,
  DEMO_MAX_OVERS,
  DEMO_TEAM_A,
  DEMO_TEAM_B,
  SeedTeamDef,
} from './demo-squads.data';
import { Innings } from './entities/innings.entity';
import { Match } from './entities/match.entity';
import { Player } from './entities/player.entity';
import { Team } from './entities/team.entity';
import { InningsStatus, MatchFormat, MatchStatus } from './enums/match.enums';
import { BallEventBusService } from './events/ball-event-bus.service';

// Dedicated 32-bit advisory lock key for idempotent concurrent demo initialization
const DEMO_INIT_ADVISORY_LOCK_KEY = 77202603;

@Injectable()
export class DemoMatchInitializerService implements OnModuleInit {
  private readonly logger = new Logger(DemoMatchInitializerService.name);
  private initPromise: Promise<void> | null = null;

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    private readonly ballEventBus: BallEventBusService,
  ) {}

  async onModuleInit(): Promise<void> {
    const simConfig = this.configService.get<SimulatorConfig>('simulator');
    if (simConfig?.demoInitEnabled === false) {
      this.logger.log('Demo match auto-initialization disabled for current environment');
      return;
    }

    await this.ensureInitialized();
  }

  async ensureInitialized(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.runIdempotentInit().catch((error: unknown) => {
        // Allow retry if a transient DB error interrupted initialization
        this.initPromise = null;
        throw error;
      });
    }
    return this.initPromise;
  }

  async initializeDemoMatch(): Promise<Match> {
    return this.dataSource.transaction(async (manager) => {
      // Serialize concurrent initialization across processes/instances
      await manager.query('SELECT pg_advisory_xact_lock($1)', [
        DEMO_INIT_ADVISORY_LOCK_KEY,
      ]);

      const teamA = await this.upsertTeamWithSquad(manager, DEMO_TEAM_A);
      const teamB = await this.upsertTeamWithSquad(manager, DEMO_TEAM_B);

      const matchRepo = manager.getRepository(Match);
      const existingMatch = await matchRepo.findOne({ where: { id: DEMO_MATCH_ID } });
      if (existingMatch) {
        this.ballEventBus.seedLastSeq(existingMatch.id, Number(existingMatch.lastSeq));
        return existingMatch;
      }

      const match = matchRepo.create({
        id: DEMO_MATCH_ID,
        teamAId: teamA.team.id,
        teamBId: teamB.team.id,
        format: MatchFormat.T20,
        status: MatchStatus.LIVE,
        currentCycle: 1,
        currentInningsNumber: 1,
        lastSeq: 0,
        maxOvers: DEMO_MAX_OVERS,
        winnerTeamId: null,
        resultSummary: null,
      });
      const savedMatch = await matchRepo.save(match);

      const openers = [...teamA.players].sort((a, b) => a.battingOrder - b.battingOrder);
      const bowlers = [...teamB.players].sort((a, b) => b.battingOrder - a.battingOrder);

      const inningsRepo = manager.getRepository(Innings);
      const initialInnings = inningsRepo.create({
        matchId: savedMatch.id,
        cycleNumber: 1,
        inningsNumber: 1,
        battingTeamId: teamA.team.id,
        bowlingTeamId: teamB.team.id,
        totalRuns: 0,
        wickets: 0,
        legalBalls: 0,
        extras: 0,
        targetRuns: null,
        strikerId: openers[0].id,
        nonStrikerId: openers[1].id,
        currentBowlerId: bowlers[0].id,
        lastBowlerId: null,
        nextBatterIndex: 3,
        freeHitPending: false,
        status: InningsStatus.IN_PROGRESS,
        completedAt: null,
      });
      await inningsRepo.save(initialInnings);

      this.ballEventBus.seedLastSeq(savedMatch.id, 0);
      this.logger.log(`Initialized demo match '${DEMO_MATCH_ID}' (cycle=1, seq=0)`);
      return savedMatch;
    });
  }

  private async runIdempotentInit(): Promise<void> {
    await this.initializeDemoMatch();
  }

  private async upsertTeamWithSquad(
    manager: EntityManager,
    def: SeedTeamDef,
  ): Promise<{ team: Team; players: Player[] }> {
    const teamRepo = manager.getRepository(Team);
    let team = await teamRepo.findOne({ where: { shortName: def.shortName } });
    if (!team) {
      team = await teamRepo.save(
        teamRepo.create({
          name: def.name,
          shortName: def.shortName,
        }),
      );
    }

    const playerRepo = manager.getRepository(Player);
    const existingPlayers = await playerRepo.find({
      where: { teamId: team.id },
      order: { battingOrder: 'ASC' },
    });

    if (existingPlayers.length === def.players.length) {
      return { team, players: existingPlayers };
    }

    const byOrder = new Map(existingPlayers.map((p) => [p.battingOrder, p]));
    const result: Player[] = [];

    for (const playerDef of def.players) {
      const existing = byOrder.get(playerDef.battingOrder);
      if (existing) {
        result.push(existing);
      } else {
        const created = await playerRepo.save(
          playerRepo.create({
            teamId: team.id,
            name: playerDef.name,
            role: playerDef.role,
            battingOrder: playerDef.battingOrder,
          }),
        );
        result.push(created);
      }
    }

    return { team, players: result };
  }
}
