import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { performance } from 'perf_hooks';
import { DataSource, Repository } from 'typeorm';
import { AI_PROVIDER, AiProvider, AiProviderError } from '../ai/interfaces/ai-provider.interface';
import { Ball } from '../matches/entities/ball.entity';
import { Innings } from '../matches/entities/innings.entity';
import { Match } from '../matches/entities/match.entity';
import { MatchMetadataCacheService } from '../simulator/match-metadata-cache.service';
import {
  AnalyzePlayerDto,
  MatchPlayersResponseDto,
  PlayerAnalysisResponseDto,
  PlayerStatsResponseDto,
} from './dto/player-analysis.dto';
import { buildDeterministicPlayerAnalysis } from './player-analysis-fallback';
import {
  buildPlayerAnalysisCacheKey,
  CachedPlayerAnalysis,
  PLAYER_ANALYSIS_CACHE_TTL_MS,
  PlayerAnalysisCacheService,
} from './player-analysis-cache.service';
import {
  PLAYER_ANALYSIS_PROMPT_VERSION,
  PLAYER_ANALYSIS_RESPONSE_SCHEMA,
  PLAYER_ANALYSIS_SYSTEM_INSTRUCTION,
} from './player-analysis.prompt';
import { validatePlayerAnalysisResponse } from './player-analysis-validator';
import {
  InningsScope,
  PlayerStatsSnapshot,
} from './player-analysis.types';
import {
  attachTeamContext,
  computePlayerStatsFromBalls,
  PlayerBallFact,
} from './player-stats.calculator';

export const MAX_IN_FLIGHT_PLAYER_ANALYSES = 4;

export function parseInningsScope(raw?: string): InningsScope {
  if (raw === undefined || raw === '') {
    return 'match';
  }
  const trimmed = raw.trim();
  if (trimmed === '1' || trimmed === '2' || trimmed === 'match') {
    return trimmed;
  }
  throw new BadRequestException("innings must be '1', '2', or 'match'");
}

function toStatsDto(snapshot: PlayerStatsSnapshot): PlayerStatsResponseDto {
  return {
    matchId: snapshot.matchId,
    cycleNumber: snapshot.cycleNumber,
    inningsScope: snapshot.inningsScope,
    asOfSeq: snapshot.asOfSeq,
    player: {
      id: snapshot.player.id,
      name: snapshot.player.name,
      teamShortName: snapshot.player.teamShortName,
      role: snapshot.player.role,
    },
    batting: snapshot.batting,
    bowling: snapshot.bowling,
    insufficientData: snapshot.insufficientData,
    limitedSample: snapshot.limitedSample,
  };
}

function toAnalysisDto(cached: CachedPlayerAnalysis): PlayerAnalysisResponseDto {
  return {
    matchId: cached.matchId,
    cycleNumber: cached.cycleNumber,
    inningsScope: cached.inningsScope,
    asOfSeq: cached.asOfSeq,
    source: cached.source,
    stats: toStatsDto(cached.stats),
    analysis: cached.analysis,
  };
}

/**
 * Provides public match player lists, immutable snapshot-consistent player statistics,
 * and quota-aware, cached, coalesced AI player performance analysis.
 *
 * Snapshot guarantee:
 * - Resolves requested `cycleNumber` once (never re-reads mutable `match.currentCycle`).
 * - Reads strictly via a single-statement PostgreSQL MVCC query scoped to `(matchId, cycleNumber[, inningsNumber])`
 *   using `IDX_balls_over_lookup` without match row locks, deriving `asOfSeq` from the highest returned `seq`.
 * - Gemini prompt and returned `stats` always come from the exact same immutable snapshot.
 */
@Injectable()
export class PlayerAnalysisService implements OnModuleDestroy {
  private readonly logger = new Logger(PlayerAnalysisService.name);
  private readonly inFlight = new Map<string, Promise<CachedPlayerAnalysis>>();
  private isShuttingDown = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly metadataCache: MatchMetadataCacheService,
    private readonly analysisCache: PlayerAnalysisCacheService,
    @Inject(AI_PROVIDER)
    private readonly aiProvider: AiProvider,
    @InjectRepository(Match)
    private readonly matchRepository: Repository<Match>,
    @InjectRepository(Innings)
    private readonly inningsRepository: Repository<Innings>,
    @InjectRepository(Ball)
    private readonly ballRepository: Repository<Ball>,
  ) {}

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;
    if (this.inFlight.size > 0) {
      await Promise.allSettled(Array.from(this.inFlight.values()));
    }
  }

  async getMatchPlayers(matchId: string): Promise<MatchPlayersResponseDto> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
      select: { id: true, teamAId: true, teamBId: true },
    });
    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const { metadata } = await this.metadataCache.getOrLoad(
      this.dataSource.manager,
      match.id,
      match.teamAId,
      match.teamBId,
    );

    const teams = [
      {
        id: metadata.teamA.id,
        name: metadata.teamA.name,
        shortName: metadata.teamA.shortName,
        players: metadata.squadA.map((p) => ({
          id: p.id,
          name: p.name,
          role: p.role,
          battingOrder: Number(p.battingOrder),
        })),
      },
      {
        id: metadata.teamB.id,
        name: metadata.teamB.name,
        shortName: metadata.teamB.shortName,
        players: metadata.squadB.map((p) => ({
          id: p.id,
          name: p.name,
          role: p.role,
          battingOrder: Number(p.battingOrder),
        })),
      },
    ];

    return {
      matchId: match.id,
      teams,
    };
  }

  async getPlayerStats(
    matchId: string,
    playerId: string,
    requestedCycle?: number,
    inningsScope: InningsScope = 'match',
  ): Promise<PlayerStatsResponseDto> {
    const snapshot = await this.getPlayerStatsSnapshot(
      matchId,
      playerId,
      requestedCycle,
      inningsScope,
    );
    return toStatsDto(snapshot);
  }

  async getPlayerStatsSnapshot(
    matchId: string,
    playerId: string,
    requestedCycle?: number,
    inningsScope: InningsScope = 'match',
  ): Promise<PlayerStatsSnapshot> {
    // 1. Resolve match and target cycle ONCE (never re-read mutable currentCycle)
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
      select: { id: true, teamAId: true, teamBId: true, currentCycle: true },
    });
    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const cycleNumber = requestedCycle ?? Number(match.currentCycle);

    // 2. Reuse immutable squad metadata cache & verify player belongs to this match
    const { metadata } = await this.metadataCache.getOrLoad(
      this.dataSource.manager,
      match.id,
      match.teamAId,
      match.teamBId,
    );
    const player = metadata.playerById.get(playerId);
    if (!player) {
      throw new NotFoundException(
        `Player '${playerId}' does not belong to match '${matchId}'`,
      );
    }

    const isTeamA = player.teamId === metadata.teamA.id;
    const playerTeam = isTeamA ? metadata.teamA : metadata.teamB;
    const opponentTeam = isTeamA ? metadata.teamB : metadata.teamA;

    // 3. Validate cycle existence via persisted innings rows
    const inningsRows = await this.inningsRepository.find({
      where: { matchId: match.id, cycleNumber },
      select: { id: true, inningsNumber: true, battingTeamId: true },
      order: { inningsNumber: 'ASC' },
    });
    if (inningsRows.length === 0) {
      throw new NotFoundException(
        `Cycle ${cycleNumber} not found for match '${matchId}'`,
      );
    }

    const targetInningsNumbers =
      inningsScope === '1' ? [1] : inningsScope === '2' ? [2] : [1, 2];

    const matchingInnings = inningsRows.filter((i) =>
      targetInningsNumbers.includes(Number(i.inningsNumber)),
    );
    const battingInningsSet = new Set<number>(
      matchingInnings
        .filter((i) => i.battingTeamId === playerTeam.id)
        .map((i) => Number(i.inningsNumber)),
    );

    if (matchingInnings.length === 0) {
      return computePlayerStatsFromBalls({
        matchId: match.id,
        cycleNumber,
        inningsScope,
        asOfSeq: 0,
        player: {
          id: player.id,
          name: player.name,
          teamId: playerTeam.id,
          teamName: playerTeam.name,
          teamShortName: playerTeam.shortName,
          role: player.role,
        },
        opponentTeam: {
          id: opponentTeam.id,
          name: opponentTeam.name,
          shortName: opponentTeam.shortName,
        },
        balls: [],
      });
    }

    // 4. Single-statement MVCC snapshot read using composite index IDX_balls_over_lookup.
    // Eliminates the extra MAX(seq) backward scan on UQ_balls_match_seq (16.7ms / 676 buffers -> ~1.6ms / 13 buffers)
    // and guarantees exact atomic point-in-time consistency without match row locks.
    const ballsQb = this.ballRepository
      .createQueryBuilder('b')
      .select([
        'b.seq',
        'b.inningsNumber',
        'b.batterId',
        'b.bowlerId',
        'b.outcome',
        'b.batterRuns',
        'b.extraRuns',
        'b.totalRuns',
        'b.isLegal',
        'b.isWicket',
      ])
      .where('b.match_id = :matchId', { matchId: match.id })
      .andWhere('b.cycle_number = :cycleNumber', { cycleNumber })
      .orderBy('b.seq', 'ASC');
    if (inningsScope === '1' || inningsScope === '2') {
      ballsQb.andWhere('b.innings_number = :inningsNumber', {
        inningsNumber: Number(inningsScope),
      });
    }
    const rawBalls = await ballsQb.getMany();
    const capturedAsOfSeq =
      rawBalls.length > 0 ? Number(rawBalls[rawBalls.length - 1].seq) : 0;

    if (capturedAsOfSeq <= 0) {
      return computePlayerStatsFromBalls({
        matchId: match.id,
        cycleNumber,
        inningsScope,
        asOfSeq: 0,
        player: {
          id: player.id,
          name: player.name,
          teamId: playerTeam.id,
          teamName: playerTeam.name,
          teamShortName: playerTeam.shortName,
          role: player.role,
        },
        opponentTeam: {
          id: opponentTeam.id,
          name: opponentTeam.name,
          shortName: opponentTeam.shortName,
        },
        balls: [],
      });
    }

    const ballFacts: PlayerBallFact[] = rawBalls.map((b) => ({
      seq: Number(b.seq),
      inningsNumber: Number(b.inningsNumber),
      batterId: b.batterId,
      bowlerId: b.bowlerId,
      outcome: b.outcome,
      batterRuns: Number(b.batterRuns),
      extraRuns: Number(b.extraRuns),
      totalRuns: Number(b.totalRuns),
      isLegal: b.isLegal,
      isWicket: b.isWicket,
    }));

    const baseSnapshot = computePlayerStatsFromBalls({
      matchId: match.id,
      cycleNumber,
      inningsScope,
      asOfSeq: capturedAsOfSeq,
      player: {
        id: player.id,
        name: player.name,
        teamId: playerTeam.id,
        teamName: playerTeam.name,
        teamShortName: playerTeam.shortName,
        role: player.role,
      },
      opponentTeam: {
        id: opponentTeam.id,
        name: opponentTeam.name,
        shortName: opponentTeam.shortName,
      },
      balls: ballFacts,
    });

    return attachTeamContext(baseSnapshot, battingInningsSet, ballFacts);
  }

  async analyzePlayer(
    matchId: string,
    playerId: string,
    dto: AnalyzePlayerDto,
  ): Promise<PlayerAnalysisResponseDto> {
    const scope: InningsScope = dto.inningsScope ?? 'match';
    const snapshot = await this.getPlayerStatsSnapshot(
      matchId,
      playerId,
      dto.cycleNumber,
      scope,
    );

    const cacheKey = buildPlayerAnalysisCacheKey(
      snapshot.matchId,
      snapshot.cycleNumber,
      snapshot.inningsScope,
      snapshot.player.id,
      snapshot.asOfSeq,
      PLAYER_ANALYSIS_PROMPT_VERSION,
    );

    // 1. Snapshot cache hit (0 Gemini calls, 0 quota)
    const cached = this.analysisCache.get(cacheKey);
    if (cached) {
      return toAnalysisDto(cached);
    }

    // 2. Insufficient data — immutable deterministic explanation, 0 Gemini calls
    if (snapshot.insufficientData) {
      const insufficientResult: CachedPlayerAnalysis = {
        matchId: snapshot.matchId,
        cycleNumber: snapshot.cycleNumber,
        inningsScope: snapshot.inningsScope,
        asOfSeq: snapshot.asOfSeq,
        source: 'DATABASE',
        stats: snapshot,
        analysis: buildDeterministicPlayerAnalysis(snapshot),
      };
      this.analysisCache.set(cacheKey, insufficientResult, PLAYER_ANALYSIS_CACHE_TTL_MS);
      return toAnalysisDto(insufficientResult);
    }

    // 3. Unconfigured provider — deterministic fallback without caching
    if (!this.aiProvider.isConfigured()) {
      return toAnalysisDto({
        matchId: snapshot.matchId,
        cycleNumber: snapshot.cycleNumber,
        inningsScope: snapshot.inningsScope,
        asOfSeq: snapshot.asOfSeq,
        source: 'DATABASE',
        stats: snapshot,
        analysis: buildDeterministicPlayerAnalysis(snapshot),
      });
    }

    // 4. Coalesce concurrent requests sharing the exact same immutable snapshot key
    const existingFlight = this.inFlight.get(cacheKey);
    if (existingFlight) {
      const shared = await existingFlight;
      return toAnalysisDto(shared);
    }

    // Bound simultaneous new in-flight AI provider executions
    if (this.isShuttingDown || this.inFlight.size >= MAX_IN_FLIGHT_PLAYER_ANALYSES) {
      this.logger.warn(
        JSON.stringify({
          event: 'player_analysis.concurrency_fallback',
          matchId: snapshot.matchId,
          cycleNumber: snapshot.cycleNumber,
          inFlight: this.inFlight.size,
        }),
      );
      return toAnalysisDto({
        matchId: snapshot.matchId,
        cycleNumber: snapshot.cycleNumber,
        inningsScope: snapshot.inningsScope,
        asOfSeq: snapshot.asOfSeq,
        source: 'DATABASE',
        stats: snapshot,
        analysis: buildDeterministicPlayerAnalysis(snapshot),
      });
    }

    const work = this.executeProviderAnalysis(cacheKey, snapshot).finally(() => {
      this.inFlight.delete(cacheKey);
    });
    this.inFlight.set(cacheKey, work);

    const result = await work;
    return toAnalysisDto(result);
  }

  getInFlightCount(): number {
    return this.inFlight.size;
  }

  private async executeProviderAnalysis(
    cacheKey: string,
    snapshot: PlayerStatsSnapshot,
  ): Promise<CachedPlayerAnalysis> {
    const start = performance.now();
    try {
      const response = await this.aiProvider.generateText({
        purpose: 'PLAYER_ANALYSIS',
        systemInstruction: PLAYER_ANALYSIS_SYSTEM_INSTRUCTION,
        userContent: JSON.stringify({ snapshot }),
        responseMimeType: 'application/json',
        responseJsonSchema: PLAYER_ANALYSIS_RESPONSE_SCHEMA,
        temperature: 0.2,
        maxOutputTokens: 512,
      });
      const durationMs = Math.round((performance.now() - start) * 100) / 100;

      const validated = validatePlayerAnalysisResponse(response.text, snapshot);
      if (!validated.valid || !validated.analysis) {
        this.logger.warn(
          JSON.stringify({
            event: 'player_analysis.validation_fallback',
            matchId: snapshot.matchId,
            cycleNumber: snapshot.cycleNumber,
            inningsScope: snapshot.inningsScope,
            asOfSeq: snapshot.asOfSeq,
            reason: validated.reason ?? 'INVALID_OUTPUT',
            durationMs,
          }),
        );
        // Do NOT cache invalid output fallbacks so future calls can succeed
        return {
          matchId: snapshot.matchId,
          cycleNumber: snapshot.cycleNumber,
          inningsScope: snapshot.inningsScope,
          asOfSeq: snapshot.asOfSeq,
          source: 'DATABASE',
          stats: snapshot,
          analysis: buildDeterministicPlayerAnalysis(snapshot),
        };
      }

      const aiResult: CachedPlayerAnalysis = {
        matchId: snapshot.matchId,
        cycleNumber: snapshot.cycleNumber,
        inningsScope: snapshot.inningsScope,
        asOfSeq: snapshot.asOfSeq,
        source: 'AI',
        stats: snapshot,
        analysis: validated.analysis,
      };
      this.analysisCache.set(cacheKey, aiResult, PLAYER_ANALYSIS_CACHE_TTL_MS);
      this.logger.log(
        JSON.stringify({
          event: 'player_analysis.generated',
          promptVersion: PLAYER_ANALYSIS_PROMPT_VERSION,
          matchId: snapshot.matchId,
          cycleNumber: snapshot.cycleNumber,
          inningsScope: snapshot.inningsScope,
          asOfSeq: snapshot.asOfSeq,
          model: response.model,
          durationMs,
        }),
      );
      return aiResult;
    } catch (error: unknown) {
      const durationMs = Math.round((performance.now() - start) * 100) / 100;
      const category =
        error instanceof AiProviderError ? error.category : 'PROVIDER_ERROR';
      this.logger.warn(
        JSON.stringify({
          event: 'player_analysis.provider_fallback',
          matchId: snapshot.matchId,
          cycleNumber: snapshot.cycleNumber,
          inningsScope: snapshot.inningsScope,
          asOfSeq: snapshot.asOfSeq,
          reason: category,
          durationMs,
        }),
      );
      // Do NOT cache transient provider/quota failures so future calls recover cleanly
      return {
        matchId: snapshot.matchId,
        cycleNumber: snapshot.cycleNumber,
        inningsScope: snapshot.inningsScope,
        asOfSeq: snapshot.asOfSeq,
        source: 'DATABASE',
        stats: snapshot,
        analysis: buildDeterministicPlayerAnalysis(snapshot),
      };
    }
  }
}
