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
import { Match } from '../../matches/entities/match.entity';
import { User } from '../../users/entities/user.entity';
import { PredictionBucket, PredictionStatus } from '../enums/prediction.enums';

@Entity({ name: 'predictions' })
@Unique('UQ_predictions_user_match_cycle_innings_over', [
  'userId',
  'matchId',
  'cycleNumber',
  'inningsNumber',
  'overNumber',
])
@Index('IDX_predictions_settlement', [
  'matchId',
  'cycleNumber',
  'inningsNumber',
  'overNumber',
  'status',
])
@Index('IDX_predictions_user_history', ['userId', 'matchId', 'cycleNumber'])
@Index('IDX_predictions_leaderboard', ['matchId', 'cycleNumber', 'status'])
@Check('CHK_predictions_cycle_number', '"cycle_number" >= 1')
@Check('CHK_predictions_innings_number', '"innings_number" IN (1, 2)')
@Check('CHK_predictions_over_number', '"over_number" >= 0 AND "over_number" <= 19')
@Check('CHK_predictions_actual_runs', '"actual_runs" IS NULL OR "actual_runs" >= 0')
@Check('CHK_predictions_points', '"points" IS NULL OR "points" IN (0, 3, 10)')
@Check(
  'CHK_predictions_status_consistency',
  `("status" = 'PENDING' AND "actual_runs" IS NULL AND "actual_bucket" IS NULL AND "points" IS NULL AND "settled_at" IS NULL)
   OR ("status" = 'SETTLED' AND "actual_runs" IS NOT NULL AND "actual_bucket" IS NOT NULL AND "points" IS NOT NULL AND "settled_at" IS NOT NULL)
   OR ("status" = 'CANCELLED' AND "actual_runs" IS NULL AND "actual_bucket" IS NULL AND "points" IS NULL AND "settled_at" IS NOT NULL)`,
)
export class Prediction {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @Column({ name: 'match_id', type: 'varchar', length: 50 })
  matchId!: string;

  @ManyToOne(() => Match, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'match_id' })
  match!: Match;

  @Column({ name: 'cycle_number', type: 'integer' })
  cycleNumber!: number;

  @Column({ name: 'innings_number', type: 'integer' })
  inningsNumber!: number;

  @Column({ name: 'over_number', type: 'integer' })
  overNumber!: number;

  @Column({
    type: 'enum',
    enum: PredictionBucket,
    enumName: 'prediction_bucket_enum',
  })
  bucket!: PredictionBucket;

  @Column({
    type: 'enum',
    enum: PredictionStatus,
    enumName: 'prediction_status_enum',
    default: PredictionStatus.PENDING,
  })
  status!: PredictionStatus;

  @Column({ name: 'actual_runs', type: 'integer', nullable: true })
  actualRuns!: number | null;

  @Column({
    name: 'actual_bucket',
    type: 'enum',
    enum: PredictionBucket,
    enumName: 'prediction_bucket_enum',
    nullable: true,
  })
  actualBucket!: PredictionBucket | null;

  @Column({ type: 'integer', nullable: true })
  points!: number | null;

  @Column({ name: 'settled_at', type: 'timestamptz', nullable: true })
  settledAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
