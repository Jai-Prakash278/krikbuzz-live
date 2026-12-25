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
} from 'typeorm';
import { DeliveryOutcome } from '../enums/match.enums';
import { Innings } from './innings.entity';
import { Match } from './match.entity';
import { Player } from './player.entity';

export enum CommentarySource {
  TEMPLATE = 'TEMPLATE',
  AI = 'AI',
}

export enum CommentaryStatus {
  PENDING = 'PENDING',
  GENERATED = 'GENERATED',
  FALLBACK = 'FALLBACK',
  FAILED = 'FAILED',
}

@Entity({ name: 'balls' })
@Unique('UQ_balls_match_seq', ['matchId', 'seq'])
@Index('IDX_balls_match_cycle_innings', ['matchId', 'cycleNumber', 'inningsNumber'])
@Index('IDX_balls_over_lookup', ['matchId', 'cycleNumber', 'inningsNumber', 'overNumber'])
@Index('IDX_balls_commentary_worker', ['matchId', 'commentaryStatus', 'createdAt'])
@Check('CHK_balls_cycle_number', '"cycle_number" >= 1')
@Check('CHK_balls_innings_number', '"innings_number" IN (1, 2)')
@Check('CHK_balls_seq', '"seq" >= 1')
@Check('CHK_balls_over_number', '"over_number" >= 0')
@Check('CHK_balls_delivery_in_over', '"delivery_in_over" >= 1')
@Check('CHK_balls_batter_runs', '"batter_runs" >= 0')
@Check('CHK_balls_extra_runs', '"extra_runs" >= 0')
@Check('CHK_balls_total_runs', '"total_runs" >= 0')
@Check('CHK_balls_score_after', '"score_after" >= 0')
@Check('CHK_balls_wickets_after', '"wickets_after" >= 0 AND "wickets_after" <= 10')
@Check('CHK_balls_legal_balls_after', '"legal_balls_after" >= 0')
export class Ball {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'match_id', type: 'varchar', length: 50 })
  matchId!: string;

  @ManyToOne(() => Match, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'match_id' })
  match!: Match;

  @Column({ name: 'cycle_number', type: 'integer' })
  cycleNumber!: number;

  @Column({ name: 'innings_id', type: 'uuid' })
  inningsId!: string;

  @ManyToOne(() => Innings, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'innings_id' })
  innings!: Innings;

  @Column({ name: 'innings_number', type: 'integer' })
  inningsNumber!: number;

  @Column({ type: 'integer' })
  seq!: number;

  @Column({ name: 'over_number', type: 'integer' })
  overNumber!: number;

  @Column({ name: 'delivery_in_over', type: 'integer' })
  deliveryInOver!: number;

  @Column({ name: 'batter_id', type: 'uuid' })
  batterId!: string;

  @ManyToOne(() => Player, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'batter_id' })
  batter!: Player;

  @Column({ name: 'bowler_id', type: 'uuid' })
  bowlerId!: string;

  @ManyToOne(() => Player, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'bowler_id' })
  bowler!: Player;

  @Column({
    type: 'enum',
    enum: DeliveryOutcome,
    enumName: 'delivery_outcome_enum',
  })
  outcome!: DeliveryOutcome;

  @Column({ name: 'batter_runs', type: 'integer' })
  batterRuns!: number;

  @Column({ name: 'extra_runs', type: 'integer' })
  extraRuns!: number;

  @Column({ name: 'total_runs', type: 'integer' })
  totalRuns!: number;

  @Column({ name: 'is_legal', type: 'boolean' })
  isLegal!: boolean;

  @Column({ name: 'is_wicket', type: 'boolean' })
  isWicket!: boolean;

  @Column({ name: 'score_after', type: 'integer' })
  scoreAfter!: number;

  @Column({ name: 'wickets_after', type: 'integer' })
  wicketsAfter!: number;

  @Column({ name: 'legal_balls_after', type: 'integer' })
  legalBallsAfter!: number;

  @Column({ type: 'text', default: '' })
  commentary!: string;

  @Column({
    name: 'commentary_source',
    type: 'enum',
    enum: CommentarySource,
    enumName: 'commentary_source_enum',
    default: CommentarySource.TEMPLATE,
  })
  commentarySource!: CommentarySource;

  @Column({
    name: 'commentary_status',
    type: 'enum',
    enum: CommentaryStatus,
    enumName: 'commentary_status_enum',
    default: CommentaryStatus.FALLBACK,
  })
  commentaryStatus!: CommentaryStatus;

  @Column({ name: 'commentary_model', type: 'varchar', length: 100, nullable: true })
  commentaryModel!: string | null;

  @Column({ name: 'commentary_updated_at', type: 'timestamptz', nullable: true })
  commentaryUpdatedAt!: Date | null;

  @Column({ name: 'commentary_attempts', type: 'integer', default: 0 })
  commentaryAttempts!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
