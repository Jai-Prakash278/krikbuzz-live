import type {
  InningsSummariesListResponse,
  InningsSummary,
  WormChartResponse,
  WormInnings,
  WormPoint,
} from '../../types/analytics';
import type { BallRecord, MatchSummary } from '../../types/match';
import type { InningsSummaryWsEvent } from '../../types/realtime';
import { BALLS_PER_OVER, formatOversFromLegalBalls } from '../../utils/cricket';

export const MAX_WORM_BUFFER = 60;

export interface WormChartState {
  matchId: string | null;
  cycleNumber: number | null;
  maxOvers: number;
  asOfSeq: number;
  innings: WormInnings[];
  /** Sorted unique applied real delivery seqs (for deduplication & inspection). */
  appliedSeqs: number[];
  isLoading: boolean;
  /** True when live buffer overflowed and caller should trigger a fresh REST snapshot. */
  needsResync: boolean;
  /** Live deliveries received while REST snapshot request is in flight. */
  buffer: BallRecord[];
}

export const initialWormChartState: WormChartState = {
  matchId: null,
  cycleNumber: null,
  maxOvers: 20,
  asOfSeq: 0,
  innings: [],
  appliedSeqs: [],
  isLoading: false,
  needsResync: false,
  buffer: [],
};

export interface WormTeamMeta {
  teamAId: string;
  teamAShortName: string;
  teamBId: string;
  teamBShortName: string;
  maxOvers: number;
}

export function extractWormTeamMeta(match: MatchSummary): WormTeamMeta {
  return {
    teamAId: match.teamA.id,
    teamAShortName: match.teamA.shortName,
    teamBId: match.teamB.id,
    teamBShortName: match.teamB.shortName,
    maxOvers: match.maxOvers,
  };
}

export type WormChartAction =
  | { type: 'START_LOAD'; matchId: string; cycleNumber: number; maxOvers?: number }
  | {
      type: 'APPLY_REST_SNAPSHOT';
      snapshot: WormChartResponse;
      teamMeta: WormTeamMeta;
    }
  | {
      type: 'APPLY_LIVE_BALL';
      ball: BallRecord;
      teamMeta: WormTeamMeta;
    }
  | { type: 'LOAD_ERROR' }
  | { type: 'CLEAR_NEEDS_RESYNC' };

function createOriginPoint(): WormPoint {
  return {
    seq: null,
    legalBalls: 0,
    overs: '0.0',
    runs: 0,
    wickets: 0,
    isWicket: false,
    isLegal: null,
    outcome: null,
    batterName: null,
    bowlerName: null,
  };
}

function ballToWormPoint(ball: BallRecord): WormPoint {
  return {
    seq: ball.seq,
    legalBalls: ball.legalBallsAfter,
    overs: formatOversFromLegalBalls(ball.legalBallsAfter),
    runs: ball.scoreAfter,
    wickets: ball.wicketsAfter,
    isWicket: ball.isWicket,
    isLegal: ball.isLegal,
    outcome: ball.outcome,
    batterName: ball.batterName,
    bowlerName: ball.bowlerName,
  };
}

function applySingleBall(
  state: WormChartState,
  ball: BallRecord,
  teamMeta: WormTeamMeta,
): WormChartState {
  if (
    state.matchId !== ball.matchId ||
    state.cycleNumber !== ball.cycleNumber
  ) {
    return state;
  }

  // Duplicate suppression strictly by seq
  if (ball.seq <= state.asOfSeq || state.appliedSeqs.includes(ball.seq)) {
    return state;
  }

  const maxLegalBalls = Math.max(1, teamMeta.maxOvers) * BALLS_PER_OVER;
  const point = ballToWormPoint(ball);

  const nextInnings = [...state.innings];
  let idx = nextInnings.findIndex((i) => i.inningsNumber === ball.inningsNumber);

  if (idx === -1) {
    const isFirst = ball.inningsNumber === 1;
    const inn1 = nextInnings.find((i) => i.inningsNumber === 1);
    const battingTeamId = isFirst
      ? teamMeta.teamAId
      : inn1
        ? inn1.battingTeamId === teamMeta.teamAId
          ? teamMeta.teamBId
          : teamMeta.teamAId
        : teamMeta.teamBId;
    const battingTeamShortName = isFirst
      ? teamMeta.teamAShortName
      : inn1
        ? inn1.battingTeamId === teamMeta.teamAId
          ? teamMeta.teamBShortName
          : teamMeta.teamAShortName
        : teamMeta.teamBShortName;
    const created: WormInnings = {
      inningsNumber: ball.inningsNumber,
      battingTeamId,
      battingTeamShortName,
      status: 'IN_PROGRESS',
      targetRuns: isFirst ? null : inn1 ? inn1.score + 1 : null,
      score: 0,
      wickets: 0,
      legalBalls: 0,
      overs: '0.0',
      points: [createOriginPoint()],
    };
    nextInnings.push(created);
    nextInnings.sort((a, b) => a.inningsNumber - b.inningsNumber);
    idx = nextInnings.findIndex((i) => i.inningsNumber === ball.inningsNumber);
  }

  // Mark innings 1 completed if innings 2 has begun
  if (ball.inningsNumber === 2) {
    const inn1Idx = nextInnings.findIndex((i) => i.inningsNumber === 1);
    if (inn1Idx >= 0 && nextInnings[inn1Idx].status !== 'COMPLETED') {
      nextInnings[inn1Idx] = { ...nextInnings[inn1Idx], status: 'COMPLETED' };
    }
  }

  const current = nextInnings[idx];
  const mergedPoints = [...current.points, point].sort((a, b) => {
    if (a.seq === null) return -1;
    if (b.seq === null) return 1;
    return a.seq - b.seq;
  });

  const targetReached =
    current.inningsNumber === 2 &&
    current.targetRuns !== null &&
    ball.scoreAfter >= current.targetRuns;
  const completed =
    ball.wicketsAfter >= 10 ||
    ball.legalBallsAfter >= maxLegalBalls ||
    targetReached;

  nextInnings[idx] = {
    ...current,
    score: ball.scoreAfter,
    wickets: ball.wicketsAfter,
    legalBalls: ball.legalBallsAfter,
    overs: formatOversFromLegalBalls(ball.legalBallsAfter),
    status: completed ? 'COMPLETED' : current.status,
    points: mergedPoints,
  };

  return {
    ...state,
    asOfSeq: Math.max(state.asOfSeq, ball.seq),
    innings: nextInnings,
    appliedSeqs: [...state.appliedSeqs, ball.seq].sort((a, b) => a - b),
  };
}

export function wormChartReducer(
  state: WormChartState,
  action: WormChartAction,
): WormChartState {
  switch (action.type) {
    case 'START_LOAD': {
      const sameIdentity =
        state.matchId === action.matchId && state.cycleNumber === action.cycleNumber;
      return {
        ...state,
        matchId: action.matchId,
        cycleNumber: action.cycleNumber,
        maxOvers: action.maxOvers ?? state.maxOvers,
        asOfSeq: sameIdentity ? state.asOfSeq : 0,
        innings: sameIdentity ? state.innings : [],
        appliedSeqs: sameIdentity ? state.appliedSeqs : [],
        isLoading: true,
        needsResync: false,
        buffer: sameIdentity ? state.buffer : [],
      };
    }

    case 'APPLY_REST_SNAPSHOT': {
      const { snapshot, teamMeta } = action;
      const sameIdentity =
        state.matchId === snapshot.matchId &&
        state.cycleNumber === snapshot.cycleNumber;

      // Ignore stale REST responses arriving after newer live state
      if (sameIdentity && state.innings.length > 0 && snapshot.asOfSeq < state.asOfSeq) {
        return {
          ...state,
          isLoading: false,
        };
      }

      // Collect unique real seqs from REST snapshot
      const seqSet = new Set<number>();
      for (const inn of snapshot.innings) {
        for (const p of inn.points) {
          if (p.seq !== null) {
            seqSet.add(p.seq);
          }
        }
      }

      let nextState: WormChartState = {
        matchId: snapshot.matchId,
        cycleNumber: snapshot.cycleNumber,
        maxOvers: snapshot.maxOvers,
        asOfSeq: snapshot.asOfSeq,
        innings: snapshot.innings.map((inn) => ({
          ...inn,
          points: [...inn.points].sort((a, b) => {
            if (a.seq === null) return -1;
            if (b.seq === null) return 1;
            return a.seq - b.seq;
          }),
        })),
        appliedSeqs: Array.from(seqSet).sort((a, b) => a - b),
        isLoading: false,
        needsResync: false,
        buffer: [],
      };

      // Replay buffered deliveries newer than the installed REST snapshot
      if (sameIdentity && state.buffer.length > 0) {
        const sortedBuffer = [...state.buffer].sort((a, b) => a.seq - b.seq);
        for (const ball of sortedBuffer) {
          if (ball.seq > nextState.asOfSeq) {
            nextState = applySingleBall(nextState, ball, teamMeta);
          }
        }
      }

      return nextState;
    }

    case 'APPLY_LIVE_BALL': {
      const { ball, teamMeta } = action;
      if (
        state.matchId !== ball.matchId ||
        state.cycleNumber !== ball.cycleNumber
      ) {
        return state;
      }

      if (state.isLoading) {
        if (state.buffer.some((b) => b.seq === ball.seq)) {
          return state;
        }
        if (state.buffer.length >= MAX_WORM_BUFFER) {
          return {
            ...state,
            needsResync: true,
          };
        }
        return {
          ...state,
          buffer: [...state.buffer, ball],
        };
      }

      return applySingleBall(state, ball, teamMeta);
    }

    case 'LOAD_ERROR':
      return {
        ...state,
        isLoading: false,
        needsResync: false,
        buffer: [],
      };

    case 'CLEAR_NEEDS_RESYNC':
      return {
        ...state,
        needsResync: false,
      };

    default:
      return state;
  }
}

export interface WormChartGeometry {
  maxLegalBalls: number;
  maxRuns: number;
  xTicks: Array<{ legalBalls: number; label: string }>;
  yTicks: number[];
}

export function computeWormChartGeometry(
  maxOvers: number,
  innings: readonly WormInnings[],
): WormChartGeometry {
  const safeOvers = Number.isFinite(maxOvers) && maxOvers > 0 ? maxOvers : 20;
  const maxLegalBalls = safeOvers * BALLS_PER_OVER;

  let highestRun = 0;
  for (const inn of innings) {
    if (inn.score > highestRun) highestRun = inn.score;
    for (const p of inn.points) {
      if (p.runs > highestRun) highestRun = p.runs;
    }
  }

  // Round vertical maximum sensibly; handle zero-score innings cleanly
  const rawMax = Math.max(highestRun, 10);
  const step =
    rawMax <= 20
      ? 5
      : rawMax <= 60
        ? 15
        : rawMax <= 120
          ? 30
          : rawMax <= 200
            ? 50
            : Math.ceil(rawMax / 4 / 25) * 25;
  const maxRuns = Math.ceil(rawMax / step) * step;

  const yTicks: number[] = [];
  for (let v = 0; v <= maxRuns; v += step) {
    yTicks.push(v);
  }

  const overStep = safeOvers <= 6 ? 1 : safeOvers <= 12 ? 2 : 5;
  const xTicks: Array<{ legalBalls: number; label: string }> = [];
  for (let ov = 0; ov <= safeOvers; ov += overStep) {
    xTicks.push({ legalBalls: ov * BALLS_PER_OVER, label: String(ov) });
  }
  if (xTicks[xTicks.length - 1]?.legalBalls !== maxLegalBalls) {
    xTicks.push({ legalBalls: maxLegalBalls, label: String(safeOvers) });
  }

  return { maxLegalBalls, maxRuns, xTicks, yTicks };
}

export interface FlattenedWormDelivery {
  inningsNumber: number;
  teamShortName: string;
  point: WormPoint;
}

export function groupDeliveriesByCoordinate(
  deliveries: readonly FlattenedWormDelivery[],
  inningsNumber: number,
  legalBalls: number,
  runs: number,
): FlattenedWormDelivery[] {
  return deliveries.filter(
    (d) =>
      d.inningsNumber === inningsNumber &&
      d.point.legalBalls === legalBalls &&
      d.point.runs === runs,
  );
}

/**
 * Safely merges a live `innings_summary` WebSocket update into an existing cached list.
 * Never downgrades a `GENERATED/AI` summary to `TEMPLATE`, never accepts older timestamps,
 * and strictly preserves `(matchId, cycleNumber, inningsNumber)` isolation.
 */
export function mergeInningsSummaryUpdate(
  existing: InningsSummariesListResponse | undefined,
  event: InningsSummaryWsEvent,
): InningsSummariesListResponse | undefined {
  if (
    !existing ||
    existing.matchId !== event.matchId ||
    existing.cycleNumber !== event.cycleNumber
  ) {
    return existing;
  }

  const idx = existing.summaries.findIndex(
    (s) => s.inningsNumber === event.inningsNumber,
  );
  if (idx === -1) {
    return existing;
  }

  const current = existing.summaries[idx];
  const currentMs = Date.parse(current.updatedAt);
  const incomingMs = Date.parse(event.updatedAt);
  if (
    Number.isFinite(currentMs) &&
    Number.isFinite(incomingMs) &&
    incomingMs < currentMs
  ) {
    return existing;
  }

  // Never downgrade an AI-generated summary back to TEMPLATE
  if (
    current.status === 'GENERATED' &&
    current.source === 'AI' &&
    event.source !== 'AI'
  ) {
    return existing;
  }

  const updated: InningsSummary = {
    ...current,
    asOfSeq: event.asOfSeq,
    status: event.status,
    source: event.source,
    summary: event.summary,
    highlights: event.highlights,
    updatedAt: event.updatedAt,
    generatedAt:
      event.status === 'GENERATED' && event.source === 'AI'
        ? event.updatedAt
        : current.generatedAt,
  };

  const next = [...existing.summaries];
  next[idx] = updated;
  return { ...existing, summaries: next };
}
