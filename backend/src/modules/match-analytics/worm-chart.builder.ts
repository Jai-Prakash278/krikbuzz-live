import { DeliveryOutcome, InningsStatus } from '../matches/enums/match.enums';
import { formatOvers } from '../simulator/engine/cricket.utils';
import {
  WormChartResponseDto,
  WormInningsDto,
  WormPointDto,
} from './dto/worm-chart.dto';

export interface WormBallFact {
  seq: number;
  inningsNumber: number;
  batterId: string;
  bowlerId: string;
  outcome: DeliveryOutcome;
  isLegal: boolean;
  isWicket: boolean;
  scoreAfter: number;
  wicketsAfter: number;
  legalBallsAfter: number;
}

export interface WormInningsMeta {
  inningsNumber: number;
  battingTeamId: string;
  battingTeamShortName: string;
  status: InningsStatus;
  targetRuns: number | null;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
}

export interface BuildWormChartInput {
  matchId: string;
  cycleNumber: number;
  maxOvers: number;
  inningsRows: readonly WormInningsMeta[];
  balls: readonly WormBallFact[];
  playerNameById: ReadonlyMap<string, string>;
}

export function createWormOriginPoint(): WormPointDto {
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

/**
 * Pure deterministic Worm Chart builder.
 *
 * - Always starts each persisted innings with the synthetic origin point (`seq: null`, `0/0` at `0.0`).
 * - Uses authoritative persisted `legalBallsAfter`, `scoreAfter`, and `wicketsAfter` directly.
 * - Never pads unplayed overs, never interpolates deliveries, and never uses fractional
 *   horizontal coordinates for illegal deliveries (wides/no-balls share `legalBalls` coordinates).
 * - Unique delivery identity is always `seq`.
 */
export function buildWormInningsPoints(
  balls: readonly WormBallFact[],
  playerNameById: ReadonlyMap<string, string>,
): WormPointDto[] {
  const ordered = [...balls].sort((a, b) => a.seq - b.seq);
  const points: WormPointDto[] = [createWormOriginPoint()];

  for (const ball of ordered) {
    const legalBalls = Number(ball.legalBallsAfter);
    points.push({
      seq: Number(ball.seq),
      legalBalls,
      overs: formatOvers(legalBalls),
      runs: Number(ball.scoreAfter),
      wickets: Number(ball.wicketsAfter),
      isWicket: Boolean(ball.isWicket),
      isLegal: Boolean(ball.isLegal),
      outcome: ball.outcome,
      batterName: playerNameById.get(ball.batterId) ?? null,
      bowlerName: playerNameById.get(ball.bowlerId) ?? null,
    });
  }

  return points;
}

export function buildWormChartResponse(
  input: BuildWormChartInput,
): WormChartResponseDto {
  const ballsByInnings = new Map<number, WormBallFact[]>();
  let asOfSeq = 0;

  for (const ball of input.balls) {
    const seq = Number(ball.seq);
    if (seq > asOfSeq) {
      asOfSeq = seq;
    }
    const bucket = ballsByInnings.get(ball.inningsNumber);
    if (bucket) {
      bucket.push(ball);
    } else {
      ballsByInnings.set(ball.inningsNumber, [ball]);
    }
  }

  const orderedInnings = [...input.inningsRows].sort(
    (a, b) => a.inningsNumber - b.inningsNumber,
  );

  const innings: WormInningsDto[] = orderedInnings.map((row) => {
    const rowBalls = ballsByInnings.get(row.inningsNumber) ?? [];
    const points = buildWormInningsPoints(rowBalls, input.playerNameById);
    const legalBalls = Number(row.legalBalls);

    return {
      inningsNumber: Number(row.inningsNumber),
      battingTeamId: row.battingTeamId,
      battingTeamShortName: row.battingTeamShortName,
      status: row.status,
      targetRuns: row.targetRuns !== null ? Number(row.targetRuns) : null,
      score: Number(row.totalRuns),
      wickets: Number(row.wickets),
      legalBalls,
      overs: formatOvers(legalBalls),
      points,
    };
  });

  return {
    matchId: input.matchId,
    cycleNumber: input.cycleNumber,
    maxOvers: input.maxOvers,
    asOfSeq,
    innings,
  };
}
