import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { FeedbackEvent } from './feedback-event.entity';
import { FeedbackKind } from './feedback-kind.enum';
import { FeedbackStatus } from './feedback-status.enum';

/** Contexte technique joint automatiquement : uniquement du technique, jamais une donnée de personne. */
export type FeedbackContext = {
  routeTitle?: string;
  module?: string;
  scope?: string;
  roles?: string[];
  browser?: string;
  platform?: string;
  language?: string;
  viewportWidth?: number;
  mobile?: boolean;
  /** Les trois dernières erreurs HTTP vues par l'écran (statut, adresse, code, heure). */
  errors?: { status: number; url: string; code?: string; at: string }[];
};

@Entity({ name: 'feedback_reports' })
export class FeedbackReport {
  @PrimaryGeneratedColumn()
  id!: number;

  /** Référence courte montrée aux personnes : A12. */
  @Column({ name: 'public_ref', type: 'varchar', length: 12, unique: true })
  publicRef!: string;

  @Column({ type: 'varchar', length: 16 })
  kind!: FeedbackKind;

  @Column({ type: 'text' })
  body!: string;

  @Column({ type: 'varchar', length: 16, default: FeedbackStatus.NEW })
  status!: FeedbackStatus;

  @Column({ name: 'page_path', type: 'varchar', length: 512, default: '' })
  pagePath!: string;

  @Column({ name: 'app_version', type: 'varchar', length: 64, default: '' })
  appVersion!: string;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  context!: FeedbackContext;

  /** Nul pour un envoi depuis la page de connexion : il n'y a pas de compte à rattacher. */
  @Column({ name: 'reporter_user_id', type: 'int', nullable: true })
  reporterUserId!: number | null;

  @Column({ name: 'reporter_email', type: 'varchar', length: 320, default: '' })
  reporterEmail!: string;

  @Column({ name: 'reporter_name', type: 'varchar', length: 200, default: '' })
  reporterName!: string;

  @Column({ name: 'notify_reporter', type: 'boolean', default: true })
  notifyReporter!: boolean;

  @Column({ name: 'admin_reply', type: 'text', nullable: true })
  adminReply!: string | null;

  @Column({ name: 'replied_at', type: 'timestamptz', nullable: true })
  repliedAt!: Date | null;

  @Column({ name: 'replied_by_user_id', type: 'int', nullable: true })
  repliedByUserId!: number | null;

  @Column({ name: 'vote_count', type: 'int', default: 0 })
  voteCount!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
  closedAt!: Date | null;

  @OneToMany(() => FeedbackEvent, (event) => event.report)
  events?: FeedbackEvent[];
}
