import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { PerfDiagnosticsService } from '../../common/telemetry/perf-diagnostics.service';
import { BallDto, SimulateDeliveryResponseDto } from '../matches/dto/ball-response.dto';
import { MatchSummaryDto } from '../matches/dto/match-response.dto';
import {
  Ball,
  CommentarySource,
  CommentaryStatus,
} from '../matches/entities/ball.entity';
import { buildDeterministicCommentary } from '../commentary/deterministic-commentary';
import { Innings } from '../matches/entities/innings.entity';
import { Match } from '../matches/entities/match.entity';
import { Player } from '../matches/entities/player.entity';
import { Team } from '../matches/entities/team.entity';
import {
  DeliveryOutcome,
  InningsStatus,
  MatchStatus,
} from '../matches/enums/match.enums';
import { BallCommittedEvent } from '../matches/events/ball-committed.event';
import { BallEventBusService } from '../matches/events/ball-event-bus.service';
import { buildMatchSummaryDto, toBallDto } from '../matches/matches.service';
import { LeaderboardService } from '../predictions/leaderboard.service';
import { PredictionSettlementService } from '../predictions/prediction-settlement.service';
import {
  calculatePredictionWindow,
  PredictionWindowCalculation,
} from '../predictions/utils/prediction-eligibility';
import { RealtimeGatewayService } from '../realtime/services/realtime-gateway.service';
import { applyDelivery, determineMatchResult } from './engine/cricket-engine';
import { BALLS_PER_OVER, EngineInningsState } from './engine/cricket.types';
import { DeliveryOutcomeGenerator } from './engine/delivery-outcome.generator';
import { MatchMetadataCacheService } from './match-metadata-cache.service';

export interface ProcessDeliveryOptions {
  outcomeOverride?: DeliveryOutcome;
}

interface CommittedDeliveryInternalResult extends SimulateDeliveryResponseDto {
  event: BallCommittedEvent;
  windowChanged: boolean;
  windowAfter: PredictionWindowCalculation;
  cycleStarted: boolean;
  settledCount: number;
  settledCycleNumber: number;
}

@Injectable()
export class DeliveryProcessorService {
  private readonly logger = new Logger(DeliveryProcessorService.name);
  private readonly outcomeGenerator: DeliveryOutcomeGenerator;
  private readonly lastLeaderboardVersionByMatch = new Map<
    string,
    { cycleNumber: number; seq: number }
  >();

  constructor(
    private readonly dataSource: DataSource,
    private readonly ballEventBus: BallEventBusService,
    private readonly predictionSettlement: PredictionSettlementService,
    private readonly leaderboardService: LeaderboardService,
    private readonly realtimeGateway: RealtimeGatewayService,
    @Optional() private readonly metadataCache?: MatchMetadataCacheService,
    @Optional() private readonly perfDiagnostics?: PerfDiagnosticsService,
  ) {
    this.outcomeGenerator = new DeliveryOutcomeGenerator();
  }

  /**
   * Canonical transactional entry point for advancing a match by one delivery.
   * Shared by both the automatic simulator scheduler and ADMIN manual simulation.
   *
   * Ordering & atomicity contract:
   * - PostgreSQL row lock (`FOR UPDATE` on `matches`) serializes deliveries & predictions.
   * - Ball persistence, innings/match updates, over settlement, and incomplete-over
   *   cancellation commit together inside one transaction.
   * - `BallCommittedEvent`, `prediction_window`, and `leaderboard` events are
   *   emitted strictly AFTER commit succeeds.
   */
  async processNextDelivery(
    matchId: string,
    options: ProcessDeliveryOptions = {},
  ): Promise<SimulateDeliveryResponseDto> {
    const now = () => (this.perfDiagnostics ? this.perfDiagnostics.now() : Date.now());
    const tickStart = now();
    let lockMs = 0;
    let ballInsertMs = 0;
    let settlementMs = 0;
    let cacheHit = false;
    let dbQueryCount = 0;

    const txStart = now();
    const committed = await this.dataSource.transaction(async (manager) => {
      // 1. Lock the match row first (shared lock ordering with PredictionsService)
      const lockStart = now();
      const lockedMatch = await manager
        .getRepository(Match)
        .createQueryBuilder('match')
        .setLock('pessimistic_write')
        .where('match.id = :matchId', { matchId })
        .getOne();
      lockMs = now() - lockStart;
      dbQueryCount += 1;

      if (!lockedMatch) {
        throw new NotFoundException(`Match '${matchId}' not found`);
      }

      let teamA: Team;
      let teamB: Team;
      let squadA: Player[];
      let squadB: Player[];
      let playerById: ReadonlyMap<string, Player>;

      if (this.metadataCache) {
        const meta = await this.metadataCache.getOrLoad(
          manager,
          lockedMatch.id,
          lockedMatch.teamAId,
          lockedMatch.teamBId,
        );
        teamA = meta.metadata.teamA;
        teamB = meta.metadata.teamB;
        squadA = meta.metadata.squadA;
        squadB = meta.metadata.squadB;
        playerById = meta.metadata.playerById;
        cacheHit = meta.cacheHit;
        dbQueryCount += meta.dbQueriesExecuted;
      } else {
        teamA = await manager.getRepository(Team).findOneByOrFail({ id: lockedMatch.teamAId });
        teamB = await manager.getRepository(Team).findOneByOrFail({ id: lockedMatch.teamBId });
        squadA = await manager.getRepository(Player).find({
          where: { teamId: teamA.id },
          order: { battingOrder: 'ASC' },
        });
        squadB = await manager.getRepository(Player).find({
          where: { teamId: teamB.id },
          order: { battingOrder: 'ASC' },
        });
        const map = new Map<string, Player>();
        for (const p of [...squadA, ...squadB]) {
          map.set(p.id, p);
        }
        playerById = map;
        dbQueryCount += 4;
      }
      lockedMatch.teamA = teamA;
      lockedMatch.teamB = teamB;

      const previousWindowCycle = Number(lockedMatch.currentCycle);
      const previousMatchStatus = lockedMatch.status;
      let cycleStarted = false;

      // 2. If previous cycle completed, immediately roll over to a new cycle (preserving global lastSeq!)
      if (lockedMatch.status === MatchStatus.COMPLETED) {
        await this.startNextMatchCycle(manager, lockedMatch, teamA, teamB, squadA, squadB);
        dbQueryCount += 2;
        cycleStarted = true;
      }

      // 3. Load current persisted innings state
      const inningsRepo = manager.getRepository(Innings);
      const currentInnings = await inningsRepo.findOneByOrFail({
        matchId: lockedMatch.id,
        cycleNumber: lockedMatch.currentCycle,
        inningsNumber: lockedMatch.currentInningsNumber,
      });
      dbQueryCount += 1;

      if (currentInnings.status === InningsStatus.COMPLETED) {
        throw new Error(
          `Inconsistent state: match '${matchId}' is LIVE but current innings is COMPLETED`,
        );
      }

      const isFirstInnings = Number(currentInnings.inningsNumber) === 1;
      const battingSquad = isFirstInnings ? squadA : squadB;
      const bowlingSquad = isFirstInnings ? squadB : squadA;
      const maxLegalBalls = lockedMatch.maxOvers * BALLS_PER_OVER;

      // 4. Fetch current over delivery count and bowler legal-ball counts using existing composite indexes
      // (UQ_innings_match_cycle_number guarantees 1:1 equivalence with innings_id)
      const currentOverNumber = Math.floor(Number(currentInnings.legalBalls) / BALLS_PER_OVER);
      const deliveriesInCurrentOver = await manager.getRepository(Ball).count({
        where: {
          matchId: lockedMatch.id,
          cycleNumber: lockedMatch.currentCycle,
          inningsNumber: lockedMatch.currentInningsNumber,
          overNumber: currentOverNumber,
        },
      });
      const bowlerStatsRows = await manager
        .getRepository(Ball)
        .createQueryBuilder('ball')
        .select('ball.bowler_id', 'bowlerId')
        .addSelect('COUNT(*)::int', 'legalBalls')
        .where('ball.match_id = :matchId', { matchId: lockedMatch.id })
        .andWhere('ball.cycle_number = :cycleNumber', { cycleNumber: lockedMatch.currentCycle })
        .andWhere('ball.innings_number = :inningsNumber', {
          inningsNumber: lockedMatch.currentInningsNumber,
        })
        .andWhere('ball.is_legal = true')
        .groupBy('ball.bowler_id')
        .getRawMany<{ bowlerId: string; legalBalls: string | number }>();
      dbQueryCount += 2;

      const windowBefore: PredictionWindowCalculation =
        cycleStarted || previousMatchStatus === MatchStatus.COMPLETED
          ? {
              matchId: lockedMatch.id,
              cycleNumber: previousWindowCycle,
              innings: null,
              over: null,
              isOpen: false,
            }
          : calculatePredictionWindow({
              matchId: lockedMatch.id,
              matchStatus: lockedMatch.status,
              cycleNumber: Number(lockedMatch.currentCycle),
              maxOvers: Number(lockedMatch.maxOvers),
              inningsNumber: Number(currentInnings.inningsNumber),
              inningsStatus: currentInnings.status,
              legalBalls: Number(currentInnings.legalBalls),
              deliveriesInCurrentOver,
            });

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

      // Reuse pre-indexed player map from immutable metadata cache
      const batter = playerById.get(result.ball.batterId);
      const bowler = playerById.get(result.ball.bowlerId);
      const commentaryNow = new Date();
      const deterministicCommentary = buildDeterministicCommentary({
        outcome: result.ball.outcome,
        batterName: batter?.name,
        bowlerName: bowler?.name,
        batterRuns: result.ball.batterRuns,
        extraRuns: result.ball.extraRuns,
        totalRuns: result.ball.totalRuns,
        isWicket: result.ball.isWicket,
        scoreAfter: result.ball.scoreAfter,
        wicketsAfter: result.ball.wicketsAfter,
      });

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
        commentary: deterministicCommentary,
        commentarySource: CommentarySource.TEMPLATE,
        commentaryStatus: CommentaryStatus.PENDING,
        commentaryModel: null,
        commentaryUpdatedAt: commentaryNow,
        commentaryAttempts: 0,
      });
      const ballInsertStart = now();
      const savedBall = await ballRepo.save(ballEntity);
      ballInsertMs = now() - ballInsertStart;
      dbQueryCount += 1;

      savedBall.batter = batter!;
      savedBall.bowler = bowler!;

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
      dbQueryCount += 1;

      // 8. Transactional prediction settlement & incomplete-over cancellation
      // Must settle a completed over BEFORE cancelling remaining pending predictions.
      let settledCount = 0;
      const settledCycleNumber = Number(lockedMatch.currentCycle);

      if (result.overCompleted || result.inningsCompleted) {
        const settleStart = now();
        if (result.overCompleted) {
          const settlement = await this.predictionSettlement.settleCompletedOver(manager, {
            matchId: lockedMatch.id,
            cycleNumber: settledCycleNumber,
            inningsNumber: Number(currentInnings.inningsNumber),
            overNumber: result.ball.overNumber,
          });
          settledCount = settlement.settledCount;
          dbQueryCount += 4;
        }

        if (result.inningsCompleted) {
          await this.predictionSettlement.cancelPendingForCompletedInnings(
            manager,
            lockedMatch.id,
            settledCycleNumber,
            Number(currentInnings.inningsNumber),
          );
          dbQueryCount += 1;
        }
        settlementMs = now() - settleStart;
      }

      // 9. Handle innings / match completion transitions
      let summaryInnings: Innings = currentInnings;
      let matchCompleted = false;

      if (result.inningsCompleted) {
        if (isFirstInnings) {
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
          dbQueryCount += 1;
          lockedMatch.currentInningsNumber = 2;
          summaryInnings = secondInnings;
        } else {
          const innings1 = await inningsRepo.findOneByOrFail({
            matchId: lockedMatch.id,
            cycleNumber: lockedMatch.currentCycle,
            inningsNumber: 1,
          });
          dbQueryCount += 1;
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
      dbQueryCount += 1;

      // Compute prediction window after this delivery commits
      const deliveriesInSummaryOver =
        summaryInnings.id === currentInnings.id ? result.nextState.deliveriesInCurrentOver : 0;
      const windowAfter = calculatePredictionWindow({
        matchId: lockedMatch.id,
        matchStatus: lockedMatch.status,
        cycleNumber: Number(lockedMatch.currentCycle),
        maxOvers: Number(lockedMatch.maxOvers),
        inningsNumber: Number(summaryInnings.inningsNumber),
        inningsStatus: summaryInnings.status,
        legalBalls: Number(summaryInnings.legalBalls),
        deliveriesInCurrentOver: deliveriesInSummaryOver,
      });

      const windowChanged =
        windowBefore.cycleNumber !== windowAfter.cycleNumber ||
        windowBefore.innings !== windowAfter.innings ||
        windowBefore.over !== windowAfter.over ||
        windowBefore.isOpen !== windowAfter.isOpen;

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

      return {
        ball: ballDto,
        match: matchDto,
        event,
        windowChanged,
        windowAfter,
        cycleStarted,
        settledCount,
        settledCycleNumber,
      } satisfies CommittedDeliveryInternalResult;
    });

    const commitDoneAt = now();
    const txMs = commitDoneAt - txStart;

    // 10. Publish committed ball strictly AFTER commit (never blocked by leaderboard SQL)
    this.ballEventBus.publish(committed.event);
    const commitToBroadcastMs = now() - commitDoneAt;

    this.perfDiagnostics?.recordDelivery({
      matchId: committed.ball.matchId,
      cycleNumber: committed.ball.cycleNumber,
      inningsNumber: committed.ball.inningsNumber,
      seq: committed.ball.seq,
      tickMs: now() - tickStart,
      lockMs,
      txMs,
      ballInsertMs,
      settlementMs,
      commitToBroadcastMs,
      cacheHit,
      dbQueryCount,
      overCompleted: committed.event.overCompleted,
      inningsCompleted: committed.event.inningsCompleted,
    });

    // 11. Emit lightweight prediction-window event when eligibility changed
    if (committed.windowChanged) {
      this.realtimeGateway.broadcastMatchEvent({
        type: 'prediction_window',
        matchId: committed.windowAfter.matchId,
        cycleNumber: committed.windowAfter.cycleNumber,
        innings: committed.windowAfter.innings,
        over: committed.windowAfter.over,
        isOpen: committed.windowAfter.isOpen,
      });
    }

    // 12. Emit fresh empty leaderboard on new cycle rollover
    if (committed.cycleStarted) {
      this.recordAndBroadcastLeaderboard(
        committed.ball.matchId,
        committed.settledCycleNumber,
        committed.ball.seq,
        [],
      );
    }

    // 13. Asynchronously broadcast updated leaderboard after settlement (non-blocking)
    if (committed.settledCount > 0) {
      void this.publishLeaderboardAfterSettlement(
        committed.ball.matchId,
        committed.settledCycleNumber,
        committed.ball.seq,
      );
    }

    return {
      ball: committed.ball,
      match: committed.match,
    };
  }

  private async publishLeaderboardAfterSettlement(
    matchId: string,
    cycleNumber: number,
    seq: number,
  ): Promise<void> {
    try {
      const snapshot = await this.leaderboardService.queryCycleLeaderboard(
        matchId,
        cycleNumber,
      );
      this.recordAndBroadcastLeaderboard(
        matchId,
        cycleNumber,
        seq,
        snapshot.leaderboard,
      );
    } catch (error: unknown) {
      this.logger.warn(
        `Failed broadcasting leaderboard for match=${matchId} cycle=${cycleNumber}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  private recordAndBroadcastLeaderboard(
    matchId: string,
    cycleNumber: number,
    seq: number,
    leaderboard: Awaited<
      ReturnType<LeaderboardService['queryCycleLeaderboard']>
    >['leaderboard'],
  ): void {
    const prev = this.lastLeaderboardVersionByMatch.get(matchId);
    // Prevent stale async snapshots from overwriting newer cycle or newer sequence state
    if (
      prev &&
      (cycleNumber < prev.cycleNumber ||
        (cycleNumber === prev.cycleNumber && seq <= prev.seq))
    ) {
      return;
    }

    this.lastLeaderboardVersionByMatch.set(matchId, { cycleNumber, seq });
    this.realtimeGateway.broadcastMatchEvent({
      type: 'leaderboard',
      matchId,
      cycleNumber,
      leaderboard,
    });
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
