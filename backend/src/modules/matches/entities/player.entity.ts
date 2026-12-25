import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { PlayerRole } from '../enums/match.enums';
import { Team } from './team.entity';

@Entity({ name: 'players' })
@Unique('UQ_players_team_batting_order', ['teamId', 'battingOrder'])
@Unique('UQ_players_team_name', ['teamId', 'name'])
@Check('CHK_players_batting_order', '"batting_order" >= 1 AND "batting_order" <= 11')
export class Player {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'team_id', type: 'uuid' })
  teamId!: string;

  @ManyToOne(() => Team, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'team_id' })
  team!: Team;

  @Column({ type: 'varchar', length: 100 })
  name!: string;

  @Column({
    type: 'enum',
    enum: PlayerRole,
    enumName: 'player_role_enum',
  })
  role!: PlayerRole;

  @Column({ name: 'batting_order', type: 'integer' })
  battingOrder!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
