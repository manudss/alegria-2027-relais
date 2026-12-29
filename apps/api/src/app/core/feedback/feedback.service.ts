import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { LEVEL_RANK } from '../access-rights/access-modules';
import { AccessRightsService } from '../access-rights/access-rights.service';
import {
  FeedbackEventType,
  FeedbackKind,
  FeedbackStatus,
  type FeedbackContext,
} from '../entities';
import { FeedbackAttachmentsService, type FeedbackScreenshot } from './feedback-attachments.service';
import { notifyFeedbackCreated, notifyFeedbackReply } from './feedback-mail';
import {
  FEEDBACK_EMAIL_MAX,
  FEEDBACK_NOTE_MAX,
  FEEDBACK_PER_ACCOUNT_PER_HOUR,
  FEEDBACK_PER_ADDRESS_PER_HOUR,
  FEEDBACK_REPLY_MAX,
  type CreateFeedbackInput,
  type FeedbackDetail,
  type FeedbackRow,
  feedbackStatusLabel,
  isFeedbackKind,
  isFeedbackStatus,
  isReplyAddress,
  normalizeAppVersion,
  normalizeBody,
  normalizeName,
  normalizePagePath,
  sanitizeContext,
} from './feedback.types';

/** Compte connecté : l'identité vient du jeton, jamais du corps de la requête. */
export type FeedbackActor = { id: number; email: string; roles: string[] } | null;

type ReportRecord = {
  id: number;
  public_ref: string;
  kind: FeedbackKind;
  body: string;
  status: FeedbackStatus;
  page_path: string;
  app_version: string;
  context: FeedbackContext | null;
  reporter_user_id: number | null;
  reporter_email: string;
  reporter_name: string;
  notify_reporter: boolean;
  admin_reply: string | null;
  replied_at: Date | string | null;
  vote_count: number;
  created_at: Date | string;
  updated_at: Date | string;
  closed_at: Date | string | null;
  has_screenshot?: boolean;
  voted_by_me?: boolean;
};

const iso = (value: Date | string | null): string | null =>
  value ? (value instanceof Date ? value.toISOString() : new Date(value).toISOString()) : null;

/**
 * Signaler / Suggérer : n'importe qui signale depuis n'importe quelle page, l'équipe traite dans
 * un tableau de suivi réservé aux administrateurs, l'auteur voit la réponse, les suggestions se
 * votent.
 *
 * Deux règles tiennent tout le module : l'auteur voit toujours ses propres signalements, et
 * l'identité d'un auteur de suggestion n'est jamais exposée dans la liste publique.
 */
@Injectable()
export class FeedbackService {
  /** Compteurs d'envoi par heure, en mémoire : ils protègent sans conserver d'adresse IP. */
  private readonly recent = new Map<string, number[]>();

  constructor(
    private readonly db: DataSource,
    private readonly accessRights: AccessRightsService,
    private readonly attachments: FeedbackAttachmentsService,
    private readonly config: ConfigService,
  ) {}

  private tooMany(message: string) {
    return new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);
  }

  private limit(key: string, max: number, message: string): void {
    const now = Date.now();
    const windowStart = now - 60 * 60 * 1000;
    const hits = (this.recent.get(key) ?? []).filter((at) => at > windowStart);
    if (hits.length >= max) throw this.tooMany(message);
    hits.push(now);
    this.recent.set(key, hits);
    // Le nettoyage évite une carte qui grossit indéfiniment sur une longue journée.
    if (this.recent.size > 5000) {
      for (const [k, v] of this.recent) if (!v.some((at) => at > windowStart)) this.recent.delete(k);
    }
  }

  private async isAdmin(userId: number, roles: string[]): Promise<boolean> {
    const grants = await this.accessRights.effective(userId, roles);
    const grant = grants['FEEDBACK'];
    if (!grant) return false;
    return grant.pairs.some((pair) => LEVEL_RANK[pair.level] >= LEVEL_RANK['VIEW']);
  }

  private async canEdit(userId: number, roles: string[]): Promise<boolean> {
    const grants = await this.accessRights.effective(userId, roles);
    const grant = grants['FEEDBACK'];
    if (!grant) return false;
    return grant.pairs.some((pair) => LEVEL_RANK[pair.level] >= LEVEL_RANK['EDIT']);
  }

  private async canManage(userId: number, roles: string[]): Promise<boolean> {
    const grants = await this.accessRights.effective(userId, roles);
    const grant = grants['FEEDBACK'];
    if (!grant) return false;
    return grant.pairs.some((pair) => LEVEL_RANK[pair.level] >= LEVEL_RANK['MANAGE']);
  }

  private row(record: ReportRecord, viewerId: number): FeedbackRow {
    return {
      id: record.id,
      ref: record.public_ref,
      kind: record.kind,
      body: record.body,
      status: record.status,
      statusLabel: feedbackStatusLabel(record.kind, record.status),
      pagePath: record.page_path,
      reporterName: record.reporter_name,
      reporterEmail: record.reporter_email,
      voteCount: record.vote_count,
      hasScreenshot: record.has_screenshot ?? false,
      adminReply: record.admin_reply,
      repliedAt: iso(record.replied_at),
      createdAt: iso(record.created_at) ?? '',
      mine: record.reporter_user_id === viewerId,
      votedByMe: record.voted_by_me ?? false,
    };
  }

  private readonly selectReport = `
    SELECT r.*,
           EXISTS (SELECT 1 FROM public.feedback_attachments a WHERE a.report_id = r.id)
             AS has_screenshot,
           EXISTS (SELECT 1 FROM public.feedback_votes v
                    WHERE v.report_id = r.id AND v.user_id = $1) AS voted_by_me
      FROM public.feedback_reports r`;

  /**
   * Création. Le compte connecté donne l'auteur ; depuis la page de connexion il n'y a pas de
   * compte, d'où l'adresse de réponse obligatoire et le plafond par adresse.
   */
  async create(
    actor: FeedbackActor,
    input: CreateFeedbackInput,
    address: string,
  ): Promise<{ id: number; ref: string }> {
    if (!isFeedbackKind(input.kind)) throw new BadRequestException('Type de signalement inconnu.');
    const kind = input.kind;
    const body = normalizeBody(input.body);

    // Champ piège : un robot le remplit, une personne ne le voit pas. On répond comme si tout
    // allait bien, sans rien enregistrer ni prévenir personne.
    if (typeof input.website === 'string' && input.website.trim() !== '')
      return { id: 0, ref: '' };

    const email =
      typeof input.replyEmail === 'string' ? input.replyEmail.trim().toLowerCase() : '';
    if (email && !isReplyAddress(email))
      throw new BadRequestException('Adresse de réponse invalide.');

    if (actor) {
      this.limit(
        `user:${actor.id}`,
        FEEDBACK_PER_ACCOUNT_PER_HOUR,
        'Vous avez envoyé plusieurs signalements à l’instant. Réessayez dans un moment.',
      );
    } else {
      if (!email)
        throw new BadRequestException(
          'Indiquez une adresse de réponse : sans compte, c’est le seul moyen de vous répondre.',
        );
      this.limit(
        `ip:${address || 'inconnue'}`,
        FEEDBACK_PER_ADDRESS_PER_HOUR,
        'Trop d’envois depuis cette connexion. Réessayez dans une heure.',
      );
    }

    const notify = input.notify === false ? false : true;
    const reporterEmail = (actor ? email || actor.email : email).slice(0, FEEDBACK_EMAIL_MAX);
    const reporterName = normalizeName(input.replyName);

    // La capture est vérifiée avant toute écriture : un fichier refusé ne laisse pas de
    // signalement orphelin.
    const screenshot = input.screenshot === undefined ? null : this.attachments.decode(input.screenshot);

    const created = await this.db.transaction(async (manager) => {
      const sequence = (await manager.query(
        `SELECT nextval('public.feedback_ref_seq'::regclass) AS value`,
      )) as { value: string | number }[];
      const ref = `A${sequence[0].value}`;
      const inserted = (await manager.query(
        `INSERT INTO public.feedback_reports
           (public_ref, kind, body, status, page_path, app_version, context,
            reporter_user_id, reporter_email, reporter_name, notify_reporter)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING id`,
        [
          ref,
          kind,
          body,
          FeedbackStatus.NEW,
          normalizePagePath(input.pagePath),
          normalizeAppVersion(input.appVersion),
          JSON.stringify(sanitizeContext(input.context)),
          actor ? actor.id : null,
          reporterEmail,
          reporterName,
          notify,
        ],
      )) as { id: number }[];
      const id = inserted[0].id;
      await manager.query(
        `INSERT INTO public.feedback_events (report_id, actor_user_id, type, to_status)
         VALUES ($1,$2,$3,$4)`,
        [id, actor ? actor.id : null, FeedbackEventType.CREATED, FeedbackStatus.NEW],
      );
      return { id, ref };
    });

    if (screenshot)
      await this.db.query(
        `INSERT INTO public.feedback_attachments
           (report_id, filename, mime_type, byte_size, content)
         VALUES ($1,$2,$3,$4,$5)`,
        [
          created.id,
          screenshot.filename,
          screenshot.mimeType,
          screenshot.content.length,
          screenshot.content,
        ],
      );

    // Une notification qui échoue ne doit pas faire perdre le signalement : l'envoi est
    // détaché de la réponse, et le service de mail ne lève jamais.
    void notifyFeedbackCreated(this.config, {
      ref: created.ref,
      kind,
      pagePath: normalizePagePath(input.pagePath),
      body,
      appVersion: normalizeAppVersion(input.appVersion),
    });
    return created;
  }

  /** Mes signalements : les miens, tous, y compris refusés, avec la réponse de l'équipe. */
  async mine(userId: number): Promise<FeedbackRow[]> {
    const rows = (await this.db.query(
      `${this.selectReport} WHERE r.reporter_user_id = $1 ORDER BY r.created_at DESC LIMIT 200`,
      [userId],
    )) as ReportRecord[];
    return rows.map((row) => this.row(row, userId));
  }

  /** Tableau de suivi : réservé au module FEEDBACK (VIEW), filtres statut, type et recherche. */
  async list(
    viewerId: number,
    query: { status?: string; kind?: string; search?: string; page?: string; pageSize?: string },
  ): Promise<{ rows: FeedbackRow[]; total: number; newCount: number }> {
    if (query.status && !isFeedbackStatus(query.status))
      throw new BadRequestException('Statut inconnu.');
    if (query.kind && !isFeedbackKind(query.kind)) throw new BadRequestException('Type inconnu.');
    const search = query.search?.trim().slice(0, 200) ?? '';

    /**
     * Les filtres sont écrits deux fois : la ligne de `selectReport` réserve $1 au compte qui
     * regarde, le comptage n'a pas ce paramètre. Deux jeux de marqueurs, une seule liste de
     * valeurs, donc aucun décalage possible.
     */
    const filters = (offset: number) => {
      const conditions: string[] = [];
      const values: unknown[] = [];
      if (query.status) {
        conditions.push(`r.status = $${offset + values.length + 1}`);
        values.push(query.status);
      }
      if (query.kind) {
        conditions.push(`r.kind = $${offset + values.length + 1}`);
        values.push(query.kind);
      }
      if (search) {
        conditions.push(`r.body ILIKE $${offset + values.length + 1}`);
        values.push(`%${search}%`);
      }
      return { clause: conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '', values };
    };

    const page = Math.max(1, Number(query.page ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize ?? 20) || 20));
    const rowsFilter = filters(1);
    const countFilter = filters(0);

    const rows = (await this.db.query(
      `${this.selectReport}${rowsFilter.clause}
       ORDER BY r.created_at DESC
       LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      [viewerId, ...rowsFilter.values],
    )) as ReportRecord[];
    const total = (await this.db.query(
      `SELECT count(*)::int AS total FROM public.feedback_reports r${countFilter.clause}`,
      countFilter.values,
    )) as { total: number }[];
    const fresh = (await this.db.query(
      `SELECT count(*)::int AS total FROM public.feedback_reports WHERE status = 'NEW'`,
    )) as { total: number }[];
    return {
      rows: rows.map((row) => this.row(row, viewerId)),
      total: total[0]?.total ?? 0,
      newCount: fresh[0]?.total ?? 0,
    };
  }

  private async record(
    id: number,
    viewerId: number,
    roles: string[],
  ): Promise<{ record: ReportRecord; admin: boolean }> {
    const rows = (await this.db.query(`${this.selectReport} WHERE r.id = $2`, [
      viewerId,
      id,
    ])) as ReportRecord[];
    const record = rows[0];
    if (!record) throw new NotFoundException('Signalement introuvable.');
    const admin = await this.isAdmin(viewerId, roles);
    if (!admin && record.reporter_user_id !== viewerId)
      throw new ForbiddenException('Ce signalement n’est pas le vôtre.');
    return { record, admin };
  }

  /** Détail : l'administration voit tout, l'auteur voit son signalement et la réponse. */
  async detail(viewerId: number, roles: string[], id: number): Promise<FeedbackDetail> {
    const { record, admin } = await this.record(id, viewerId, roles);
    const events = (await this.db.query(
      `SELECT e.type, e.from_status, e.to_status, e.note, e.created_at, u.email AS actor
         FROM public.feedback_events e
         LEFT JOIN public.users u ON u.id = e.actor_user_id
        WHERE e.report_id = $1
        ORDER BY e.created_at ASC`,
      [id],
    )) as {
      type: string;
      from_status: FeedbackStatus | null;
      to_status: FeedbackStatus | null;
      note: string | null;
      created_at: Date | string;
      actor: string | null;
    }[];
    const attachment = (await this.db.query(
      `SELECT filename, mime_type, byte_size FROM public.feedback_attachments WHERE report_id = $1`,
      [id],
    )) as { filename: string; mime_type: string; byte_size: number }[];

    return {
      ...this.row(record, viewerId),
      appVersion: record.app_version,
      // Le contexte technique est réservé à l'administration : l'auteur sait ce qui part, sans
      // recevoir un écran de diagnostic.
      context: admin ? (record.context ?? {}) : {},
      notifyReporter: record.notify_reporter,
      screenshot: attachment[0]
        ? {
            filename: attachment[0].filename,
            mimeType: attachment[0].mime_type,
            byteSize: attachment[0].byte_size,
          }
        : null,
      events: events.map((event) => ({
        type: event.type,
        fromStatus: event.from_status,
        toStatus: event.to_status,
        note: event.note,
        at: iso(event.created_at) ?? '',
        actor: event.actor ?? '',
      })),
    };
  }

  /**
   * Traitement par l'administration : changement d'état, réponse, note. Chaque changement laisse
   * un événement ; rien n'est écrasé en silence.
   */
  async update(
    actor: { id: number; email: string; roles: string[] },
    id: number,
    patch: { status?: unknown; reply?: unknown; note?: unknown },
  ): Promise<{ id: number; status: FeedbackStatus; statusLabel: string; replied: boolean }> {
    if (!(await this.canEdit(actor.id, actor.roles)))
      throw new ForbiddenException('Droits insuffisants pour traiter les signalements.');
    const rows = (await this.db.query(
      `SELECT id, kind, status FROM public.feedback_reports WHERE id = $1`,
      [id],
    )) as { id: number; kind: FeedbackKind; status: FeedbackStatus }[];
    const report = rows[0];
    if (!report) throw new NotFoundException('Signalement introuvable.');

    const status = patch.status === undefined ? null : patch.status;
    if (status !== null && !isFeedbackStatus(status))
      throw new BadRequestException('Statut inconnu.');
    const reply =
      typeof patch.reply === 'string' && patch.reply.trim() ? patch.reply.trim() : null;
    if (reply && reply.length > FEEDBACK_REPLY_MAX)
      throw new BadRequestException(`La réponse dépasse ${FEEDBACK_REPLY_MAX} caractères.`);
    const note = typeof patch.note === 'string' && patch.note.trim() ? patch.note.trim() : null;
    if (note && note.length > FEEDBACK_NOTE_MAX)
      throw new BadRequestException(`La note dépasse ${FEEDBACK_NOTE_MAX} caractères.`);
    if (!status && !reply && !note)
      throw new BadRequestException('Rien à enregistrer : statut, réponse ou note.');

    await this.db.transaction(async (manager) => {
      const nextStatus = (status as FeedbackStatus | null) ?? report.status;
      const closed =
        nextStatus === FeedbackStatus.FIXED || nextStatus === FeedbackStatus.REJECTED;
      await manager.query(
        `UPDATE public.feedback_reports
            SET status = $2,
                admin_reply = COALESCE($3, admin_reply),
                replied_at = CASE WHEN $3::text IS NULL THEN replied_at ELSE now() END,
                replied_by_user_id = CASE WHEN $3::text IS NULL THEN replied_by_user_id ELSE $4 END,
                closed_at = CASE WHEN $5::boolean THEN COALESCE(closed_at, now()) ELSE NULL END,
                updated_at = now()
          WHERE id = $1`,
        [id, nextStatus, reply, actor.id, closed],
      );
      if (status && status !== report.status) {
        await manager.query(
          `INSERT INTO public.feedback_events
             (report_id, actor_user_id, type, from_status, to_status, note)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [id, actor.id, FeedbackEventType.STATUS, report.status, status, note],
        );
      }
      if (reply) {
        await manager.query(
          `INSERT INTO public.feedback_events (report_id, actor_user_id, type, note)
           VALUES ($1,$2,$3,$4)`,
          [id, actor.id, FeedbackEventType.REPLY, reply.slice(0, FEEDBACK_NOTE_MAX)],
        );
      }
      if (note && !status) {
        await manager.query(
          `INSERT INTO public.feedback_events (report_id, actor_user_id, type, note)
           VALUES ($1,$2,$3,$4)`,
          [id, actor.id, FeedbackEventType.STATUS, note],
        );
      }
    });

    if (reply) {
      const who = (await this.db.query(
        `SELECT public_ref, reporter_email, notify_reporter
           FROM public.feedback_reports WHERE id = $1`,
        [id],
      )) as { public_ref: string; reporter_email: string; notify_reporter: boolean }[];
      void notifyFeedbackReply(this.config, {
        ref: who[0]?.public_ref ?? '',
        kind: report.kind,
        reporterEmail: who[0]?.reporter_email ?? '',
        notifyReporter: who[0]?.notify_reporter ?? false,
        reply,
      });
    }

    const finalStatus = (status as FeedbackStatus | null) ?? report.status;
    return {
      id,
      status: finalStatus,
      statusLabel: feedbackStatusLabel(report.kind, finalStatus),
      replied: Boolean(reply),
    };
  }

  /** +1 : un par personne, retirable, seulement sur une suggestion. */
  async toggleVote(
    userId: number,
    id: number,
  ): Promise<{ voted: boolean; voteCount: number }> {
    const rows = (await this.db.query(
      `SELECT id, kind FROM public.feedback_reports WHERE id = $1`,
      [id],
    )) as { id: number; kind: FeedbackKind }[];
    const report = rows[0];
    if (!report) throw new NotFoundException('Signalement introuvable.');
    if (report.kind !== FeedbackKind.SUGGESTION)
      throw new BadRequestException('Seules les suggestions se votent.');

    const voted = await this.db.transaction(async (manager) => {
      const existing = (await manager.query(
        `SELECT 1 FROM public.feedback_votes WHERE report_id = $1 AND user_id = $2`,
        [id, userId],
      )) as unknown[];
      if (existing.length) {
        await manager.query(
          `DELETE FROM public.feedback_votes WHERE report_id = $1 AND user_id = $2`,
          [id, userId],
        );
        await manager.query(
          `INSERT INTO public.feedback_events (report_id, actor_user_id, type, note)
           VALUES ($1,$2,$3,$4)`,
          [id, userId, FeedbackEventType.VOTE, '+1 retiré'],
        );
        return false;
      }
      await manager.query(
        `INSERT INTO public.feedback_votes (report_id, user_id) VALUES ($1,$2)`,
        [id, userId],
      );
      await manager.query(
        `INSERT INTO public.feedback_events (report_id, actor_user_id, type, note)
         VALUES ($1,$2,$3,$4)`,
        [id, userId, FeedbackEventType.VOTE, '+1 ajouté'],
      );
      return true;
    });

    // Le compteur est recalculé depuis les votes : il ne peut pas dériver.
    const counted = (await this.db.query(
      `UPDATE public.feedback_reports r
          SET vote_count = (SELECT count(*) FROM public.feedback_votes v WHERE v.report_id = r.id),
              updated_at = now()
        WHERE r.id = $1
        RETURNING vote_count`,
      [id],
    )) as { vote_count: number }[];
    return { voted, voteCount: counted[0]?.vote_count ?? 0 };
  }

  /** Liste votable : texte et état public, jamais l'identité de la personne qui a écrit. */
  async suggestions(viewerId: number): Promise<FeedbackRow[]> {
    const rows = (await this.db.query(
      `${this.selectReport}
        WHERE r.kind = $2
        ORDER BY r.vote_count DESC, r.created_at DESC
        LIMIT 200`,
      [viewerId, FeedbackKind.SUGGESTION],
    )) as ReportRecord[];
    return rows.map((row) => ({
      ...this.row(row, viewerId),
      reporterName: '',
      reporterEmail: '',
    }));
  }

  /** La capture d'un signalement : jamais publique, servie à l'auteur ou à l'administration. */
  async screenshot(
    viewerId: number,
    roles: string[],
    id: number,
  ): Promise<FeedbackScreenshot> {
    await this.record(id, viewerId, roles);
    const file = await this.attachments.read(id);
    if (!file) throw new NotFoundException('Aucune capture pour ce signalement.');
    return file;
  }

  /**
   * Fin du rassemblement : tout est effacé, capture et historique compris. C'est la seule purge
   * prévue, et elle demande le niveau Gérer : rien ne s'efface par accident.
   */
  async purgeAll(actor: { id: number; email: string; roles: string[] }): Promise<{ deleted: number }> {
    if (!(await this.canManage(actor.id, actor.roles)))
      throw new ForbiddenException('Droits insuffisants pour effacer les signalements.');
    const rows = (await this.db.query('SELECT count(*)::int AS total FROM public.feedback_reports')) as {
      total: number;
    }[];
    await this.db.query('DELETE FROM public.feedback_reports');
    return { deleted: rows[0]?.total ?? 0 };
  }

  /** Compteur de nouveaux, pour la pastille du menu (module FEEDBACK). */
  async newCount(): Promise<{ newCount: number }> {
    const rows = (await this.db.query(
      `SELECT count(*)::int AS total FROM public.feedback_reports WHERE status = 'NEW'`,
    )) as { total: number }[];
    return { newCount: rows[0]?.total ?? 0 };
  }
}
