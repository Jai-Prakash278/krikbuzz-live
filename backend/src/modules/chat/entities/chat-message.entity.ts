import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Match } from '../../matches/entities/match.entity';
import { User } from '../../users/entities/user.entity';

export enum ChatModerationStatus {
  APPROVED = 'APPROVED',
}

@Entity({ name: 'chat_messages' })
@Index('IDX_chat_messages_match_history', ['matchId', 'createdAt', 'id'])
@Index('IDX_chat_messages_user_recent', ['userId', 'createdAt'])
@Check('CHK_chat_messages_cycle_number', '"cycle_number" >= 1')
@Check('CHK_chat_messages_text_nonempty', "char_length(btrim(\"text\")) > 0 AND char_length(\"text\") <= 500")
export class ChatMessage {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'match_id', type: 'varchar', length: 50 })
  matchId!: string;

  @ManyToOne(() => Match, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'match_id' })
  match!: Match;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @Column({ name: 'cycle_number', type: 'integer' })
  cycleNumber!: number;

  @Column({ type: 'varchar', length: 500 })
  text!: string;

  @Column({
    name: 'moderation_status',
    type: 'enum',
    enum: ChatModerationStatus,
    enumName: 'chat_moderation_status_enum',
    default: ChatModerationStatus.APPROVED,
  })
  moderationStatus!: ChatModerationStatus;

  @Column({ name: 'moderation_provider', type: 'varchar', length: 50 })
  moderationProvider!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
