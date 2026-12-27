import type { DeliveryOutcome } from './realtime';

export type InningsStatus = 'IN_PROGRESS' | 'COMPLETED';

export type InningsScope = '1' | '2' | 'match';

export type InningsSummaryStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'GENERATED'
  | 'FALLBACK'
  | 'FAILED';

export type InningsSummarySource = 'AI' | 'TEMPLATE';

export interface WormPoint {
  seq: number | null;
  legalBalls: number;
  overs: string;
  runs: number;
  wickets: number;
  isWicket: boolean;
  isLegal: boolean | null;
  outcome: DeliveryOutcome | null;
  batterName: string | null;
  bowlerName: string | null;
}

export interface WormInnings {
  inningsNumber: number;
  battingTeamId: string;
  battingTeamShortName: string;
  status: InningsStatus;
  targetRuns: number | null;
  score: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  points: WormPoint[];
}

export interface WormChartResponse {
  matchId: string;
  cycleNumber: number;
  maxOvers: number;
  asOfSeq: number;
  innings: WormInnings[];
}

export interface InningsSummarySnapshot {
  runRate: number;
  totalRuns: number;
  wickets: number;
  overs: string;
  totalExtras: number;
  wides: number;
  noBalls: number;
  battingTeamName: string;
  battingTeamShortName: string;
  bowlingTeamName: string;
  bowlingTeamShortName: string;
  completionReason: 'OVERS_COMPLETED' | 'ALL_OUT' | 'TARGET_REACHED';
  targetRuns: number | null;
  chaseResultSummary: string | null;
}

export interface InningsSummary {
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  asOfSeq: number;
  status: InningsSummaryStatus;
  source: InningsSummarySource;
  summary: string;
  highlights: [string, string, string];
  statsSnapshot: InningsSummarySnapshot;
  generatedAt: string | null;
  updatedAt: string;
}

export interface InningsSummariesListResponse {
  matchId: string;
  cycleNumber: number;
  summaries: InningsSummary[];
}

export interface InningsSummaryGenerateResponse {
  accepted: boolean;
  outcome: 'QUEUED' | 'ALREADY_GENERATED' | 'ALREADY_PROCESSING';
  summary: InningsSummary;
}

export interface MatchSquadPlayer {
  id: string;
  name: string;
  role: string;
  battingOrder: number;
}

export interface MatchSquadTeam {
  id: string;
  name: string;
  shortName: string;
  players: MatchSquadPlayer[];
}

export interface MatchPlayersResponse {
  matchId: string;
  teams: MatchSquadTeam[];
}

export interface PlayerIdentity {
  id: string;
  name: string;
  teamShortName: string;
  role: string;
}

export interface PlayerBattingStats {
  didNotBat: boolean;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  dotBalls: number;
  dotBallPercentage: number;
  isOut: boolean;
}

export interface PlayerBowlingStats {
  didNotBowl: boolean;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
  dotBalls: number;
  wides: number;
  noBalls: number;
}

export interface PlayerStatsResponse {
  matchId: string;
  cycleNumber: number;
  inningsScope: InningsScope;
  asOfSeq: number;
  player: PlayerIdentity;
  batting: PlayerBattingStats;
  bowling: PlayerBowlingStats;
  insufficientData: boolean;
  limitedSample: boolean;
}

export type PlayerAnalysisSource = 'AI' | 'DATABASE';

export interface PlayerAnalysisContent {
  overview: string;
  strengths: string;
  impact: string;
  areasForImprovement: string;
}

export interface PlayerAnalysisRequest {
  cycleNumber?: number;
  inningsScope?: InningsScope;
}

export interface PlayerAnalysisResponse {
  matchId: string;
  cycleNumber: number;
  inningsScope: InningsScope;
  asOfSeq: number;
  source: PlayerAnalysisSource;
  stats: PlayerStatsResponse;
  analysis: PlayerAnalysisContent;
}
