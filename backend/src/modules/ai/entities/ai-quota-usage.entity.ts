import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'ai_quota_usage' })
export class AiQuotaUsage {
  @PrimaryColumn({ name: 'usage_date', type: 'date' })
  usageDate!: string;

  @PrimaryColumn({ type: 'varchar', length: 32 })
  purpose!: string;

  @Column({ name: 'used_count', type: 'integer', default: 0 })
  usedCount!: number;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
