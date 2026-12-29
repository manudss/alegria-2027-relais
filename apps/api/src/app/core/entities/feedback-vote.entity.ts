import {
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { FeedbackReport } from './feedback-report.entity';

/** Un +1 par personne et par suggestion, retirable. */
@Entity({ name: 'feedback_votes' })
export class FeedbackVote {
  @PrimaryColumn({ name: 'report_id', type: 'int' })
  reportId!: number;

  @PrimaryColumn({ name: 'user_id', type: 'int' })
  userId!: number;

  @ManyToOne(() => FeedbackReport, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'report_id', foreignKeyConstraintName: 'FK_feedback_votes_report' })
  report!: FeedbackReport;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
