import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { BallDto, SimulateDeliveryResponseDto } from '../matches/dto/ball-response.dto';
import { MatchSummaryDto } from '../matches/dto/match-response.dto';
import { Ball } from '../matches/entities/ball.entity';
import { Innings } from '../matches/entities/innings.entity';
import { Match } from '../matches/entities/match.entity';
import { Player } from '../matches/entities/player.entity';
import { Team } from '../matches/entities/team.entity';
import {
  DeliveryOutcome,
  InningsStatus,
  MatchStatus,
} from '../matches/enums/match.enums';
import { BallEventBusService } from '../matches/events/ball-event-bus.service';
import { BallCommittedEvent } from '../matches/events/ball-committed.event';
import { buildMatchSummaryDto, toBallDto } from '../matches/matches.service';
import { applyDelivery, determineMatchResult } from './engine/cricket-engine';
import { BALLS_PER_OVER, EngineInningsState } from './engine/cricket.types';
import { DeliveryOutcomeGenerator } from './engine/delivery-outcome.generator';

export interface ProcessDeliveryOptions {
  outcomeOverride?: DeliveryOutcome;
}

export interface CommittedDeliveryInternalResult extends SimulateDeliveryResponseDto {
  event: BallCommittedEvent;
}

@Injectable()
export class DeliveryProcessorService {
  private readonly outcomeGenerator: DeliveryOutcomeGenerator;

  constructor(
    private readonly dataSource: DataSource,
    private readonly ballEventBus: BallEventBusService,
  ) {
    this.outcomeGenerator = new DeliveryOutcomeGenerator();
  }

  /**
   * Canonical transactional entry point for advancing a match by one delivery.
   * Shared by both the automatic simulator scheduler and ADMIN manual simulation.
   *
   * Ordering contract:
   * - PostgreSQL row lock (`FOR UPDATE` on `matches`) serializes writes and sequence allocation.
   * - `BallCommittedEvent` is published ONLY after the transaction commits.
   * - `BallEventBusService` orders publication strictly by ascending `seq` per matchId.
   */
  async processNextDelivery(
    matchId: string,
    options: ProcessDeliveryOptions = {},
  ): Promise<SimulateDeliveryResponseDto> {
    const committed = await this.dataSource.transaction(async (manager) => {
      // 1. Lock the match row first (consistent lock ordering for future P5 prediction locking)
      const lockedMatch = await manager
        .getRepository(Match)
        .createQueryBuilder('match')
        .setLock('pessimistic_write')
        .where('match.id = :matchId', { matchId })
        .getOne();

      if (!lockedMatch) {
        throw new NotFoundException(`Match '${matchId}' not found`);
      }

      const [teamA, teamB] = await Promise.all([
        manager.getRepository(Team).findOneByOrFail({ id: lockedMatch.teamAId }),
        manager.getRepository(Team).findOneByOrFail({ id: lockedMatch.teamBId }),
      ]);
      lockedMatch.teamA = teamA;
      lockedMatch.teamB = teamB;

      const [squadA, squadB] = await Promise.all([
        manager.getRepository(Player).find({
          where: { teamId: teamA.id },
          order: { battingOrder: 'ASC' },
        }),
        manager.getRepository(Player).find({
          where: { teamId: teamB.id },
          order: { battingOrder: 'ASC' },
        }),
      ]);

      // 2. If previous cycle completed, immediately roll over to a new cycle (preserving global lastSeq!)
      if (lockedMatch.status === MatchStatus.COMPLETED) {
        await this.startNextMatchCycle(manager, lockedMatch, teamA, teamB, squadA, squadB);
      }

      // 3. Load current persisted innings state
      const inningsRepo = manager.getRepository(Innings);
      const currentInnings = await inningsRepo.findOneByOrFail({
        matchId: lockedMatch.id,
        cycleNumber: lockedMatch.currentCycle,
        inningsNumber: lockedMatch.currentInningsNumber,
      });

      if (currentInnings.status === InningsStatus.COMPLETED) {
        throw new Error(
          `Inconsistent state: match '${matchId}' is LIVE but current innings is COMPLETED`,
        );
      }

      const isFirstInnings = Number(currentInnings.inningsNumber) === 1;
      const battingSquad = isFirstInnings ? squadA : squadB;
      const bowlingSquad = isFirstInnings ? squadB : squadA;
      const maxLegalBalls = lockedMatch.maxOvers * BALLS_PER_OVER;

      // 4. Fetch current over delivery count and bowler legal-ball counts for this innings
      const currentOverNumber = Math.floor(Number(currentInnings.legalBalls) / BALLS_PER_OVER);
      const [deliveriesInCurrentOver, bowlerStatsRows] = await Promise.all([
        manager.getRepository(Ball).count({
          where: {
            inningsId: currentInnings.id,
            overNumber: currentOverNumber,
          },
        }),
        manager
          .getRepository(Ball)
          .createQueryBuilder('ball')
          .select('ball.bowler_id', 'bowlerId')
          .addSelect('COUNT(*)::int', 'legalBalls')
          .where('ball.innings_id = :inningsId', { inningsId: currentInnings.id })
          .andWhere('ball.is_legal = true')
          .groupBy('ball.bowler_id')
          .getRawMany<{ bowlerId: string; legalBalls: string | number }>(),
      ]);

      const bowlerLegalBalls: Record<string, number> = {};
      for (const row of bowlerStatsRows) {
        bowlerLegalBalls[row.bowlerId] = Number(row.legalBalls);
      }

      const engineState: EngineInningsState = {
        inningsNumber: Number(currentInnings.inningsNumber) as 1 | 2,
        status: currentInnings.status,
        totalRuns: Number(currentInnings.totalRuns),
        wickets: Number(currentInnings.wickets),
        legalBalls: Number(currentInnings.legalBalls),
        extras: Number(currentInnings.extras),
        maxLegalBalls,
        targetRuns: currentInnings.targetRuns !== null ? Number(currentInnings.targetRuns) : null,
        strikerId: currentInnings.strikerId ?? battingSquad[0].id,
        nonStrikerId: currentInnings.nonStrikerId ?? battingSquad[1].id,
        currentBowlerId:
          currentInnings.currentBowlerId ?? bowlingSquad[bowlingSquad.length - 1].id,
        lastBowlerId: currentInnings.lastBowlerId,
        nextBatterIndex: Number(currentInnings.nextBatterIndex),
        freeHitPending: Boolean(currentInnings.freeHitPending),
        deliveriesInCurrentOver,
        bowlerLegalBalls,
      };

      // 5. Generate outcome (respecting free hit) and apply pure scoring rules
      const outcome =
        options.outcomeOverride ?? this.outcomeGenerator.generate(engineState.freeHitPending);
      const result = applyDelivery(engineState, outcome, battingSquad, bowlingSquad);

      // 6. Allocate strictly increasing sequence number from locked match row
      const nextSeq = Number(lockedMatch.lastSeq) + 1;

      const ballRepo = manager.getRepository(Ball);
      const ballEntity = ballRepo.create({
        matchId: lockedMatch.id,
        cycleNumber: lockedMatch.currentCycle,
        inningsId: currentInnings.id,
        inningsNumber: currentInnings.inningsNumber,
        seq: nextSeq,
        overNumber: result.ball.overNumber,
        deliveryInOver: result.ball.deliveryInOver,
        batterId: result.ball.batterId,
        bowlerId: result.ball.bowlerId,
        outcome: result.ball.outcome,
        batterRuns: result.ball.batterRuns,
        extraRuns: result.ball.extraRuns,
        totalRuns: result.ball.totalRuns,
        isLegal: result.ball.isLegal,
        isWicket: result.ball.isWicket,
        scoreAfter: result.ball.scoreAfter,
        wicketsAfter: result.ball.wicketsAfter,
        legalBallsAfter: result.ball.legalBallsAfter,
      });
      const savedBall = await ballRepo.save(ballEntity);

      // Attach player names for DTO serialization without extra query
      const playerById = new Map<string, Player>();
      for (const p of [...squadA, ...squadB]) {
        playerById.set(p.id, p);
      }
      savedBall.batter = playerById.get(savedBall.batterId)!;
      savedBall.bowler = playerById.get(savedBall.bowlerId)!;

      // 7. Update current innings totals and state
      currentInnings.totalRuns = result.nextState.totalRuns;
      currentInnings.wickets = result.nextState.wickets;
      currentInnings.legalBalls = result.nextState.legalBalls;
      currentInnings.extras = result.nextState.extras;
      currentInnings.strikerId = result.nextState.strikerId;
      currentInnings.nonStrikerId = result.nextState.nonStrikerId;
      currentInnings.currentBowlerId = result.nextState.currentBowlerId;
      currentInnings.lastBowlerId = result.nextState.lastBowlerId;
      currentInnings.nextBatterIndex = result.nextState.nextBatterIndex;
      currentInnings.freeHitPending = result.nextState.freeHitPending;

      if (result.inningsCompleted) {
        currentInnings.status = InningsStatus.COMPLETED;
        currentInnings.completedAt = new Date();
      }
      await inningsRepo.save(currentInnings);

      // 8. Handle innings / match completion transitions
      let summaryInnings: Innings = currentInnings;
      let matchCompleted = false;

      if (result.inningsCompleted) {
        if (isFirstInnings) {
          // Initialize second innings immediately with target = firstInnings + 1
          const secondInnings = await this.createInitialInnings(
            manager,
            lockedMatch.id,
            lockedMatch.currentCycle,
            2,
            teamB.id,
            teamA.id,
            squadB,
            squadA,
            currentInnings.totalRuns + 1,
          );
          lockedMatch.currentInningsNumber = 2;
          summaryInnings = secondInnings;
        } else {
          const innings1 = await inningsRepo.findOneByOrFail({
            matchId: lockedMatch.id,
            cycleNumber: lockedMatch.currentCycle,
            inningsNumber: 1,
          });
          const matchResult = determineMatchResult(
            teamA,
            teamB,
            Number(innings1.totalRuns),
            Number(currentInnings.totalRuns),
            Number(currentInnings.wickets),
          );
          lockedMatch.status = MatchStatus.COMPLETED;
          lockedMatch.winnerTeamId = matchResult.winnerTeamId;
          lockedMatch.resultSummary = matchResult.resultSummary;
          matchCompleted = true;
        }
      }

      lockedMatch.lastSeq = nextSeq;
      await manager.getRepository(Match).save(lockedMatch);

      const ballDto: BallDto = toBallDto(savedBall);
      const matchDto: MatchSummaryDto = buildMatchSummaryDto(lockedMatch, summaryInnings);

      const event: BallCommittedEvent = {
        type: 'ball',
        matchId: lockedMatch.id,
        cycleNumber: ballDto.cycleNumber,
        inningsNumber: ballDto.inningsNumber,
        overNumber: ballDto.overNumber,
        deliveryInOver: ballDto.deliveryInOver,
        seq: ballDto.seq,
        ball: ballDto,
        match: matchDto,
        overCompleted: result.overCompleted,
        inningsCompleted: result.inningsCompleted,
        matchCompleted,
        committedAt: new Date().toISOString(),
      };

      return { ball: ballDto, match: matchDto, event } satisfies CommittedDeliveryInternalResult;
    });

    // 9. Publish internal event strictly AFTER database commit succeeds
    this.ballEventBus.publish(committed.event);

    return {
      ball: committed.ball,
      match: committed.match,
    };
  }

  private async startNextMatchCycle(
    manager: EntityManager,
    match: Match,
    teamA: Team,
    teamB: Team,
    squadA: Player[],
    squadB: Player[],
  ): Promise<Innings> {
    const nextCycle = Number(match.currentCycle) + 1;
    match.currentCycle = nextCycle;
    match.currentInningsNumber = 1;
    match.status = MatchStatus.LIVE;
    match.winnerTeamId = null;
    match.resultSummary = null;
    // Deliberately DO NOT reset match.lastSeq so sequence numbers stay strictly increasing across cycles!
    await manager.getRepository(Match).save(match);

    return this.createInitialInnings(
      manager,
      match.id,
      nextCycle,
      1,
      teamA.id,
      teamB.id,
      squadA,
      squadB,
      null,
    );
  }

  private async createInitialInnings(
    manager: EntityManager,
    matchId: string,
    cycleNumber: number,
    inningsNumber: 1 | 2,
    battingTeamId: string,
    bowlingTeamId: string,
    battingSquad: Player[],
    bowlingSquad: Player[],
    targetRuns: number | null,
  ): Promise<Innings> {
    const openers = [...battingSquad].sort((a, b) => a.battingOrder - b.battingOrder);
    const bowlers = [...bowlingSquad].sort((a, b) => b.battingOrder - a.battingOrder);

    const inningsRepo = manager.getRepository(Innings);
    return inningsRepo.save(
      inningsRepo.create({
        matchId,
        cycleNumber,
        inningsNumber,
        battingTeamId,
        bowlingTeamId,
        totalRuns: 0,
        wickets: 0,
        legalBalls: 0,
        extras: 0,
        targetRuns,
        strikerId: openers[0].id,
        nonStrikerId: openers[1].id,
        currentBowlerId: bowlers[0].id,
        lastBowlerId: null,
        nextBatterIndex: 3,
        freeHitPending: false,
        status: InningsStatus.IN_PROGRESS,
        completedAt: null,
      }),
    );
  }
}
