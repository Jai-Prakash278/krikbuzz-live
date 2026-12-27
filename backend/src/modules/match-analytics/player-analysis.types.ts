export type InningsScope = '1' | '2' | 'match';

export type PlayerAnalysisSource = 'AI' | 'DATABASE';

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

export interface PlayerTeamContext {
  teamTotalRuns: number;
  teamWickets: number;
  teamOvers: string;
  teamRunRate: number;
}

export interface PlayerSampleSize {
  ballsFaced: number;
  legalBallsBowled: number;
  widesBowled: number;
  noBallsBowled: number;
  widesFaced: number;
  totalRecordedInvolvements: number;
}

export interface PlayerStatsSnapshot {
  matchId: string;
  cycleNumber: number;
  inningsScope: InningsScope;
  asOfSeq: number;
  player: {
    id: string;
    name: string;
    teamId: string;
    teamName: string;
    teamShortName: string;
    role: string;
  };
  opponentTeam: {
    id: string;
    name: string;
    shortName: string;
  };
  batting: PlayerBattingStats;
  bowling: PlayerBowlingStats;
  teamContext: PlayerTeamContext;
  sampleSize: PlayerSampleSize;
  insufficientData: boolean;
  limitedSample: boolean;
}

export interface PlayerAnalysisContent {
  overview: string;
  strengths: string;
  impact: string;
  areasForImprovement: string;
}
