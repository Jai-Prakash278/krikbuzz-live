import type { CommentaryItem } from '../../types/commentary';
import type { BallRecord, MatchSummary } from '../../types/match';
import type { LeaderboardEntry, PredictionWindow } from '../../types/predictions';
import type {
  BallWsEvent,
  CommentaryWsEvent,
  PredictionWindowWsEvent,
} from '../../types/realtime';
import {
  BALLS_PER_OVER,
  calculateRunRate,
  formatOversFromLegalBalls,
} from '../../utils/cricket';

export interface FirstInningsSummary {
  battingShortName: string;
  totalRuns: number;
  wickets: number;
  overs: string;
}

export interface LiveMatchState {
  matchId: string | null;
  match: MatchSummary | null;
  /** Complete persisted balls for the active cycle only, sorted by seq ASC. */
  cycleBalls: BallRecord[];
  firstInningsSummary: FirstInningsSummary | null;
  targetRuns: number | null;
  lastSeq: number;
  predictionWindow: PredictionWindow | null;
  leaderboard: LeaderboardEntry[];
  leaderboardCycle: number | null;
  /** Monotonic counter incremented when score or wickets change (for subtle flash). */
  scoreTick: number;
}

export const initialLiveMatchState: LiveMatchState = {
  matchId: null,
  match: null,
  cycleBalls: [],
  firstInningsSummary: null,
  targetRuns: null,
  lastSeq: 0,
  predictionWindow: null,
  leaderboard: [],
  leaderboardCycle: null,
  scoreTick: 0,
};

export type LiveMatchAction =
  | { type: 'RESET_MATCH'; matchId: string }
  | {
      type: 'INIT_FROM_REST';
      match: MatchSummary;
      balls: BallRecord[];
    }
  | { type: 'REFRESH_SUMMARY'; match: MatchSummary }
  | { type: 'APPLY_BALL'; event: BallWsEvent }
  | { type: 'APPLY_COMMENTARY'; event: CommentaryWsEvent }
  | { type: 'MERGE_COMMENTARY_RECOVERY'; matchId: string; items: CommentaryItem[] }
  | { type: 'SET_PREDICTION_WINDOW'; window: PredictionWindow | PredictionWindowWsEvent }
  | { type: 'SET_LEADERBOARD'; cycleNumber: number; leaderboard: LeaderboardEntry[] };

function deriveFirstInningsSummary(
  match: MatchSummary,
  cycleBalls: readonly BallRecord[],
): FirstInningsSummary | null {
  const inn1Balls = cycleBalls.filter((b) => b.inningsNumber === 1);
  if (inn1Balls.length === 0) return null;
  const last = inn1Balls[inn1Balls.length - 1];
  const battingShortName =
    match.currentInningsNumber === 1
      ? match.battingTeamShortName
      : match.bowlingTeamShortName;
  return {
    battingShortName,
    totalRuns: last.scoreAfter,
    wickets: last.wicketsAfter,
    overs: formatOversFromLegalBalls(last.legalBallsAfter),
  };
}

function ballWsEventToRecord(event: BallWsEvent): BallRecord {
  return {
    id: event.id,
    matchId: event.matchId,
    cycleNumber: event.cycleNumber,
    inningsNumber: event.inningsNumber,
    seq: event.seq,
    overNumber: event.overNumber,
    deliveryInOver: event.deliveryInOver,
    overs: event.overs,
    batterId: event.batterId,
    batterName: event.batterName,
    bowlerId: event.bowlerId,
    bowlerName: event.bowlerName,
    outcome: event.outcome,
    batterRuns: event.batterRuns,
    extraRuns: event.extraRuns,
    totalRuns: event.totalRuns,
    isLegal: event.isLegal,
    isWicket: event.isWicket,
    scoreAfter: event.scoreAfter,
    wicketsAfter: event.wicketsAfter,
    legalBallsAfter: event.legalBallsAfter,
    commentary: event.commentary ?? '',
    commentarySource: event.commentarySource ?? 'TEMPLATE',
    commentaryStatus: event.commentaryStatus ?? 'PENDING',
    commentaryModel: event.commentaryModel ?? null,
    commentaryUpdatedAt: event.commentaryUpdatedAt ?? event.createdAt,
    createdAt: event.createdAt,
  };
}

function shouldReplaceCommentary(
  existing: BallRecord,
  incomingSource: 'AI' | 'TEMPLATE',
  incomingUpdatedAt: string | null,
): boolean {
  const existingMs = existing.commentaryUpdatedAt
    ? Date.parse(existing.commentaryUpdatedAt)
    : 0;
  const incomingMs = incomingUpdatedAt ? Date.parse(incomingUpdatedAt) : 0;

  if (existingMs > 0 && incomingMs > 0 && incomingMs < existingMs) {
    return false;
  }
  // Never downgrade AI commentary back to TEMPLATE
  if (existing.commentarySource === 'AI' && incomingSource === 'TEMPLATE') {
    return false;
  }
  // Allow upgrade or strictly newer timestamp
  if (incomingSource === 'AI' && existing.commentarySource !== 'AI') {
    return true;
  }
  return incomingMs >= existingMs;
}

export function liveMatchReducer(
  state: LiveMatchState,
  action: LiveMatchAction,
): LiveMatchState {
  switch (action.type) {
    case 'RESET_MATCH':
      return {
        ...initialLiveMatchState,
        matchId: action.matchId,
      };

    case 'INIT_FROM_REST': {
      const { match, balls } = action;
      // Never allow a stale REST snapshot to overwrite newer live state
      if (state.match && state.match.id === match.id && state.lastSeq > match.latestSeq) {
        return state;
      }

      const sortedUnique = new Map<number, BallRecord>();
      for (const b of balls) {
        if (b.matchId === match.id && b.cycleNumber === match.currentCycle) {
          sortedUnique.set(b.seq, b);
        }
      }
      const cycleBalls = Array.from(sortedUnique.values()).sort((a, b) => a.seq - b.seq);
      const maxBallSeq = balls.reduce((max, b) => (b.seq > max ? b.seq : max), 0);
      const effectiveLastSeq = Math.max(match.latestSeq, maxBallSeq);

      const firstInningsSummary = deriveFirstInningsSummary(match, cycleBalls);
      const targetRuns =
        match.targetRuns ??
        (match.currentInningsNumber === 2 && firstInningsSummary
          ? firstInningsSummary.totalRuns + 1
          : null);

      return {
        ...state,
        matchId: match.id,
        match: {
          ...match,
          latestSeq: effectiveLastSeq,
          targetRuns,
        },
        cycleBalls,
        firstInningsSummary,
        targetRuns,
        lastSeq: effectiveLastSeq,
      };
    }

    case 'REFRESH_SUMMARY': {
      const { match } = action;
      if (!state.match || state.match.id !== match.id) {
        return {
          ...state,
          matchId: match.id,
          match,
          targetRuns: match.targetRuns,
          lastSeq: match.latestSeq,
        };
      }
      // Never advance lastSeq or wipe cycleBalls ahead of WebSocket replay;
      // ordered ball replay applies missed innings/cycle transitions without gaps.
      if (match.latestSeq !== state.lastSeq) {
        return state;
      }
      return {
        ...state,
        match: {
          ...state.match,
          status: match.status,
          resultSummary: match.resultSummary,
          winnerTeamId: match.winnerTeamId,
          targetRuns: match.targetRuns ?? state.targetRuns,
        },
        targetRuns: match.targetRuns ?? state.targetRuns,
      };
    }

    case 'APPLY_BALL': {
      const { event } = action;
      if (!state.match || event.matchId !== state.match.id) {
        return state;
      }
      // Duplicate suppression
      if (event.seq <= state.lastSeq) {
        return state;
      }

      const prevMatch = state.match;
      const isNewCycle = event.cycleNumber > prevMatch.currentCycle;
      if (event.cycleNumber < prevMatch.currentCycle) {
        return state;
      }

      const incomingRecord = ballWsEventToRecord(event);
      const baseBalls = isNewCycle ? [] : state.cycleBalls;
      const existingIdx = baseBalls.findIndex((b) => b.seq === event.seq);
      const cycleBalls =
        existingIdx >= 0
          ? baseBalls.map((b, i) => (i === existingIdx ? incomingRecord : b))
          : [...baseBalls, incomingRecord];

      const isFirstInnings = event.inningsNumber === 1;
      const maxLegalBalls = prevMatch.maxOvers * BALLS_PER_OVER;

      const fallbackInn1Summary: FirstInningsSummary | null =
        !isNewCycle && event.inningsNumber === 2 && prevMatch.currentInningsNumber === 1
          ? {
              battingShortName: prevMatch.battingTeamShortName,
              totalRuns: prevMatch.score,
              wickets: prevMatch.wickets,
              overs: prevMatch.overs,
            }
          : null;

      const firstInningsSummary = isNewCycle
        ? isFirstInnings
          ? deriveFirstInningsSummary(prevMatch, cycleBalls)
          : null
        : event.inningsNumber === 2
          ? state.firstInningsSummary ??
            deriveFirstInningsSummary(prevMatch, cycleBalls) ??
            fallbackInn1Summary
          : deriveFirstInningsSummary(prevMatch, cycleBalls);

      const targetRuns = isFirstInnings
        ? null
        : firstInningsSummary
          ? firstInningsSummary.totalRuns + 1
          : state.targetRuns;

      const firstInningsTeamShort =
        state.firstInningsSummary?.battingShortName ??
        (prevMatch.currentInningsNumber === 1
          ? prevMatch.battingTeamShortName
          : prevMatch.bowlingTeamShortName);
      const secondInningsTeamShort =
        firstInningsTeamShort === prevMatch.teamA.shortName
          ? prevMatch.teamB.shortName
          : prevMatch.teamA.shortName;

      const battingTeamShortName = isFirstInnings
        ? isNewCycle
          ? prevMatch.teamA.shortName
          : firstInningsTeamShort
        : isNewCycle
          ? prevMatch.teamB.shortName
          : secondInningsTeamShort;
      const bowlingTeamShortName =
        battingTeamShortName === prevMatch.teamA.shortName
          ? prevMatch.teamB.shortName
          : prevMatch.teamA.shortName;

      const extras =
        !isNewCycle && event.inningsNumber === prevMatch.currentInningsNumber
          ? prevMatch.extras + event.extraRuns
          : event.extraRuns;

      const currentRunRate = calculateRunRate(event.scoreAfter, event.legalBallsAfter);
      let requiredRunRate: number | null = null;
      if (targetRuns !== null) {
        const remainingRuns = Math.max(0, targetRuns - event.scoreAfter);
        const remainingBalls = Math.max(0, maxLegalBalls - event.legalBallsAfter);
        requiredRunRate =
          remainingRuns === 0
            ? 0
            : remainingBalls > 0
              ? Number(((remainingRuns * BALLS_PER_OVER) / remainingBalls).toFixed(2))
              : null;
      }

      const matchCompleted =
        !isFirstInnings &&
        ((targetRuns !== null && event.scoreAfter >= targetRuns) ||
          event.wicketsAfter >= 10 ||
          event.legalBallsAfter >= maxLegalBalls);

      const scoreChanged =
        isNewCycle ||
        prevMatch.score !== event.scoreAfter ||
        prevMatch.wickets !== event.wicketsAfter ||
        prevMatch.currentInningsNumber !== event.inningsNumber;

      const updatedMatch: MatchSummary = {
        ...prevMatch,
        currentCycle: event.cycleNumber,
        currentInningsNumber: event.inningsNumber,
        battingTeamShortName,
        bowlingTeamShortName,
        score: event.scoreAfter,
        wickets: event.wicketsAfter,
        extras,
        legalBalls: event.legalBallsAfter,
        overs: event.overs,
        currentRunRate,
        targetRuns,
        requiredRunRate,
        latestSeq: event.seq,
        status: matchCompleted ? 'COMPLETED' : 'LIVE',
        resultSummary: isNewCycle ? null : prevMatch.resultSummary,
      };

      const clearStaleWindow =
        isNewCycle ||
        (state.predictionWindow !== null &&
          state.predictionWindow.innings !== null &&
          state.predictionWindow.innings < event.inningsNumber);

      return {
        ...state,
        match: updatedMatch,
        cycleBalls,
        firstInningsSummary,
        targetRuns,
        lastSeq: event.seq,
        predictionWindow: clearStaleWindow ? null : state.predictionWindow,
        leaderboard: isNewCycle ? [] : state.leaderboard,
        leaderboardCycle: isNewCycle ? event.cycleNumber : state.leaderboardCycle,
        scoreTick: scoreChanged ? state.scoreTick + 1 : state.scoreTick,
      };
    }

    case 'APPLY_COMMENTARY': {
      const { event } = action;
      if (!state.match || event.matchId !== state.match.id) {
        return state;
      }
      if (event.cycleNumber !== state.match.currentCycle) {
        return state;
      }

      let changed = false;
      const cycleBalls = state.cycleBalls.map((ball) => {
        if (ball.seq !== event.seq || ball.cycleNumber !== event.cycleNumber) {
          return ball;
        }
        if (!shouldReplaceCommentary(ball, event.source, event.updatedAt)) {
          return ball;
        }
        changed = true;
        return {
          ...ball,
          commentary: event.commentary,
          commentarySource: event.source,
          commentaryStatus: event.source === 'AI' ? ('GENERATED' as const) : ('FALLBACK' as const),
          commentaryUpdatedAt: event.updatedAt,
        };
      });

      if (!changed) return state;
      // Never advances lastSeq!
      return {
        ...state,
        cycleBalls,
      };
    }

    case 'MERGE_COMMENTARY_RECOVERY': {
      if (!state.match || action.matchId !== state.match.id || action.items.length === 0) {
        return state;
      }
      const bySeq = new Map<number, CommentaryItem>();
      for (const item of action.items) {
        if (item.cycleNumber === state.match.currentCycle) {
          bySeq.set(item.seq, item);
        }
      }
      if (bySeq.size === 0) return state;

      let changed = false;
      const cycleBalls = state.cycleBalls.map((ball) => {
        const update = bySeq.get(ball.seq);
        if (!update || update.cycleNumber !== ball.cycleNumber) return ball;
        if (!shouldReplaceCommentary(ball, update.source, update.updatedAt)) {
          return ball;
        }
        changed = true;
        return {
          ...ball,
          commentary: update.commentary,
          commentarySource: update.source,
          commentaryStatus: update.status,
          commentaryUpdatedAt: update.updatedAt,
        };
      });

      return changed ? { ...state, cycleBalls } : state;
    }

    case 'SET_PREDICTION_WINDOW': {
      const incoming = action.window;
      if (!state.match || incoming.matchId !== state.match.id) {
        return state;
      }
      // Never accept a prediction window from a past or unapplied future cycle/innings
      if (incoming.cycleNumber !== state.match.currentCycle) {
        return state;
      }
      if (
        incoming.innings !== null &&
        incoming.innings > state.match.currentInningsNumber
      ) {
        return state;
      }
      return {
        ...state,
        predictionWindow: {
          matchId: incoming.matchId,
          cycleNumber: incoming.cycleNumber,
          innings: incoming.innings,
          over: incoming.over,
          isOpen: incoming.isOpen,
          allowedBuckets:
            'allowedBuckets' in incoming
              ? incoming.allowedBuckets
              : ['0-5', '6-10', '11+'],
        },
      };
    }

    case 'SET_LEADERBOARD': {
      if (!state.match) return state;
      if (
        state.leaderboardCycle !== null &&
        action.cycleNumber < state.leaderboardCycle
      ) {
        return state;
      }
      return {
        ...state,
        leaderboardCycle: action.cycleNumber,
        leaderboard: action.leaderboard,
      };
    }

    default:
      return state;
  }
}
