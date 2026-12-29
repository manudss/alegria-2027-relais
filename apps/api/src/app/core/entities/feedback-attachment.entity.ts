import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { FeedbackReport } from './feedback-report.entity';

/**
 * La capture jointe à un signalement, une seule par signalement, en base.
 * Le contenu n'est servi qu'à l'auteur et à l'administration, jamais en public.
 */
@Entity({ name: 'feedback_attachments' })
export class FeedbackAttachment {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'report_id', type: 'int' })
  reportId!: number;

  @ManyToOne(() => FeedbackReport, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'report_id', foreignKeyConstraintName: 'FK_feedback_attachments_report' })
  report!: FeedbackReport;

  @Column({ type: 'varchar', length: 200 })
  filename!: string;

  @Column({ name: 'mime_type', type: 'varchar', length: 64 })
  mimeType!: string;

  @Column({ name: 'byte_size', type: 'int' })
  byteSize!: number;

  @Column({ type: 'bytea' })
  content!: Buffer;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
