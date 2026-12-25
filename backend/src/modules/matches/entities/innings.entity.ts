import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { InningsStatus } from '../enums/match.enums';
import { Match } from './match.entity';
import { Player } from './player.entity';
import { Team } from './team.entity';

@Entity({ name: 'innings' })
@Unique('UQ_innings_match_cycle_number', ['matchId', 'cycleNumber', 'inningsNumber'])
@Index('IDX_innings_match_cycle', ['matchId', 'cycleNumber'])
@Check('CHK_innings_cycle_number', '"cycle_number" >= 1')
@Check('CHK_innings_number', '"innings_number" IN (1, 2)')
@Check('CHK_innings_total_runs', '"total_runs" >= 0')
@Check('CHK_innings_wickets', '"wickets" >= 0 AND "wickets" <= 10')
@Check('CHK_innings_legal_balls', '"legal_balls" >= 0')
@Check('CHK_innings_extras', '"extras" >= 0')
@Check('CHK_innings_target_runs', '"target_runs" IS NULL OR "target_runs" >= 1')
@Check('CHK_innings_next_batter_index', '"next_batter_index" >= 1')
export class Innings {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'match_id', type: 'varchar', length: 50 })
  matchId!: string;

  @ManyToOne(() => Match, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'match_id' })
  match!: Match;

  @Column({ name: 'cycle_number', type: 'integer' })
  cycleNumber!: number;

  @Column({ name: 'innings_number', type: 'integer' })
  inningsNumber!: number;

  @Column({ name: 'batting_team_id', type: 'uuid' })
  battingTeamId!: string;

  @ManyToOne(() => Team, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'batting_team_id' })
  battingTeam!: Team;

  @Column({ name: 'bowling_team_id', type: 'uuid' })
  bowlingTeamId!: string;

  @ManyToOne(() => Team, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'bowling_team_id' })
  bowlingTeam!: Team;

  @Column({ name: 'total_runs', type: 'integer', default: 0 })
  totalRuns!: number;

  @Column({ type: 'integer', default: 0 })
  wickets!: number;

  @Column({ name: 'legal_balls', type: 'integer', default: 0 })
  legalBalls!: number;

  @Column({ type: 'integer', default: 0 })
  extras!: number;

  @Column({ name: 'target_runs', type: 'integer', nullable: true })
  targetRuns!: number | null;

  @Column({ name: 'striker_id', type: 'uuid', nullable: true })
  strikerId!: string | null;

  @ManyToOne(() => Player, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'striker_id' })
  striker!: Player | null;

  @Column({ name: 'non_striker_id', type: 'uuid', nullable: true })
  nonStrikerId!: string | null;

  @ManyToOne(() => Player, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'non_striker_id' })
  nonStriker!: Player | null;

  @Column({ name: 'current_bowler_id', type: 'uuid', nullable: true })
  currentBowlerId!: string | null;

  @ManyToOne(() => Player, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'current_bowler_id' })
  currentBowler!: Player | null;

  @Column({ name: 'last_bowler_id', type: 'uuid', nullable: true })
  lastBowlerId!: string | null;

  @ManyToOne(() => Player, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'last_bowler_id' })
  lastBowler!: Player | null;

  @Column({ name: 'next_batter_index', type: 'integer', default: 3 })
  nextBatterIndex!: number;

  @Column({ name: 'free_hit_pending', type: 'boolean', default: false })
  freeHitPending!: boolean;

  @Column({
    type: 'enum',
    enum: InningsStatus,
    enumName: 'innings_status_enum',
    default: InningsStatus.IN_PROGRESS,
  })
  status!: InningsStatus;

  @Column({ name: 'started_at', type: 'timestamptz', default: () => 'now()' })
  startedAt!: Date;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt!: Date | null;
}
