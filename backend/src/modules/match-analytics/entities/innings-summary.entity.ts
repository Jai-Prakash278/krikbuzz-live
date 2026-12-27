import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { Innings } from '../../matches/entities/innings.entity';
import { Match } from '../../matches/entities/match.entity';

export enum InningsSummaryStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  GENERATED = 'GENERATED',
  FALLBACK = 'FALLBACK',
  FAILED = 'FAILED',
}

export enum InningsSummarySource {
  AI = 'AI',
  TEMPLATE = 'TEMPLATE',
}

export interface InningsBatterSnapshot {
  playerId: string;
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
}

export interface InningsBowlerSnapshot {
  playerId: string;
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
  dotBalls: number;
  wides: number;
  noBalls: number;
}

export interface InningsOverSnapshot {
  overNumber: number;
  displayOver: number;
  runs: number;
  wickets: number;
  legalBalls: number;
}

export interface InningsWicketSnapshot {
  seq: number;
  overNumber: number;
  displayOver: number;
  overs: string;
  batterId: string;
  batterName: string;
  bowlerId: string;
  bowlerName: string;
  scoreAfter: number;
  wicketsAfter: number;
}

export interface InningsPhaseSnapshot {
  label: 'powerplay' | 'middle' | 'death';
  fromDisplayOver: number;
  toDisplayOver: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
}

export type InningsCompletionReason =
  | 'OVERS_COMPLETED'
  | 'ALL_OUT'
  | 'TARGET_REACHED';

export interface InningsStatsSnapshot {
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  battingTeamId: string;
  battingTeamName: string;
  battingTeamShortName: string;
  bowlingTeamId: string;
  bowlingTeamName: string;
  bowlingTeamShortName: string;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  totalExtras: number;
  wides: number;
  noBalls: number;
  runRate: number;
  targetRuns: number | null;
  completionReason: InningsCompletionReason;
  asOfSeq: number;
  topBatters: InningsBatterSnapshot[];
  topBowlers: InningsBowlerSnapshot[];
  highestScoringOvers: InningsOverSnapshot[];
  wicketSequence: InningsWicketSnapshot[];
  phases: InningsPhaseSnapshot[];
  chaseResultSummary: string | null;
}

@Entity({ name: 'innings_summaries' })
@Unique('UQ_innings_summaries_match_cycle_innings', [
  'matchId',
  'cycleNumber',
  'inningsNumber',
])
@Index('IDX_innings_summaries_worker_poll', ['status', 'leaseExpiresAt', 'nextAttemptAt'], {
  where: `"status" IN ('PENDING', 'PROCESSING')`,
})
@Check('CHK_innings_summaries_cycle_number', '"cycle_number" >= 1')
@Check('CHK_innings_summaries_innings_number', '"innings_number" IN (1, 2)')
@Check('CHK_innings_summaries_as_of_seq', '"as_of_seq" >= 1')
@Check('CHK_innings_summaries_attempts', '"attempts" >= 0')
export class InningsSummary {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'match_id', type: 'varchar', length: 50 })
  matchId!: string;

  @ManyToOne(() => Match, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'match_id' })
  match!: Match;

  @Column({ name: 'innings_id', type: 'uuid' })
  inningsId!: string;

  @ManyToOne(() => Innings, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'innings_id' })
  innings!: Innings;

  @Column({ name: 'cycle_number', type: 'integer' })
  cycleNumber!: number;

  @Column({ name: 'innings_number', type: 'integer' })
  inningsNumber!: number;

  @Column({ name: 'as_of_seq', type: 'integer' })
  asOfSeq!: number;

  @Column({
    type: 'enum',
    enum: InningsSummaryStatus,
    enumName: 'innings_summary_status_enum',
    default: InningsSummaryStatus.PENDING,
  })
  status!: InningsSummaryStatus;

  @Column({
    type: 'enum',
    enum: InningsSummarySource,
    enumName: 'innings_summary_source_enum',
    default: InningsSummarySource.TEMPLATE,
  })
  source!: InningsSummarySource;

  @Column({ type: 'text' })
  summary!: string;

  @Column({ type: 'jsonb' })
  highlights!: [string, string, string];

  @Column({ name: 'stats_snapshot', type: 'jsonb' })
  statsSnapshot!: InningsStatsSnapshot;

  @Column({ type: 'varchar', length: 100, nullable: true })
  model!: string | null;

  @Column({ type: 'integer', default: 0 })
  attempts!: number;

  @Column({ name: 'processing_token', type: 'uuid', nullable: true })
  processingToken!: string | null;

  @Column({ name: 'lease_expires_at', type: 'timestamptz', nullable: true })
  leaseExpiresAt!: Date | null;

  @Column({ name: 'next_attempt_at', type: 'timestamptz', nullable: true })
  nextAttemptAt!: Date | null;

  @Column({ name: 'failure_code', type: 'varchar', length: 64, nullable: true })
  failureCode!: string | null;

  @Column({ name: 'generated_at', type: 'timestamptz', nullable: true })
  generatedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
