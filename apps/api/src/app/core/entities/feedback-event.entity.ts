import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { FeedbackEventType } from './feedback-event-type.enum';
import { FeedbackReport } from './feedback-report.entity';
import { FeedbackStatus } from './feedback-status.enum';

/** L'historique d'un signalement : chaque changement laisse une ligne, jamais réécrite. */
@Entity({ name: 'feedback_events' })
export class FeedbackEvent {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'report_id', type: 'int' })
  reportId!: number;

  @ManyToOne(() => FeedbackReport, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'report_id', foreignKeyConstraintName: 'FK_feedback_events_report' })
  report!: FeedbackReport;

  @Column({ name: 'actor_user_id', type: 'int', nullable: true })
  actorUserId!: number | null;

  @Column({ type: 'varchar', length: 16 })
  type!: FeedbackEventType;

  @Column({ name: 'from_status', type: 'varchar', length: 16, nullable: true })
  fromStatus!: FeedbackStatus | null;

  @Column({ name: 'to_status', type: 'varchar', length: 16, nullable: true })
  toStatus!: FeedbackStatus | null;

  @Column({ type: 'text', nullable: true })
  note!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
