import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { MatchFormat, MatchStatus } from '../enums/match.enums';
import { Team } from './team.entity';

@Entity({ name: 'matches' })
@Check('CHK_matches_current_cycle', '"current_cycle" >= 1')
@Check('CHK_matches_current_innings', '"current_innings_number" IN (1, 2)')
@Check('CHK_matches_last_seq', '"last_seq" >= 0')
@Check('CHK_matches_max_overs', '"max_overs" >= 1')
export class Match {
  @PrimaryColumn({ type: 'varchar', length: 50 })
  id!: string;

  @Column({ name: 'team_a_id', type: 'uuid' })
  teamAId!: string;

  @ManyToOne(() => Team, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'team_a_id' })
  teamA!: Team;

  @Column({ name: 'team_b_id', type: 'uuid' })
  teamBId!: string;

  @ManyToOne(() => Team, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'team_b_id' })
  teamB!: Team;

  @Column({
    type: 'enum',
    enum: MatchFormat,
    enumName: 'match_format_enum',
    default: MatchFormat.T20,
  })
  format!: MatchFormat;

  @Column({
    type: 'enum',
    enum: MatchStatus,
    enumName: 'match_status_enum',
    default: MatchStatus.LIVE,
  })
  status!: MatchStatus;

  @Column({ name: 'current_cycle', type: 'integer', default: 1 })
  currentCycle!: number;

  @Column({ name: 'current_innings_number', type: 'integer', default: 1 })
  currentInningsNumber!: number;

  @Column({ name: 'last_seq', type: 'integer', default: 0 })
  lastSeq!: number;

  @Column({ name: 'max_overs', type: 'integer', default: 20 })
  maxOvers!: number;

  @Column({ name: 'winner_team_id', type: 'uuid', nullable: true })
  winnerTeamId!: string | null;

  @ManyToOne(() => Team, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'winner_team_id' })
  winnerTeam!: Team | null;

  @Column({ name: 'result_summary', type: 'varchar', length: 255, nullable: true })
  resultSummary!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
