import { PGlite } from '@electric-sql/pglite';
import { ForbiddenException, HttpException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { DataSource, QueryRunner } from 'typeorm';
import { FEEDBACK_SCHEMA } from '../../../database/feedback.schema';
import { CreateFeedback1793600000000 } from '../../../database/migrations/1793600000000-CreateFeedback';
import type { AccessRightsService } from '../access-rights/access-rights.service';
import type { ConfigService } from '@nestjs/config';
import { FeedbackAttachmentsService } from './feedback-attachments.service';
import { FeedbackKind, FeedbackStatus } from '../entities';
import { FeedbackService } from './feedback.service';

const PEOPLE = `
  CREATE TABLE users(id int PRIMARY KEY, email text, "isActive" bool NOT NULL);
  INSERT INTO users VALUES
    (101,'staff@example.test',true),
    (102,'auteur@example.test',true),
    (103,'autre@example.test',true);
`;

const staff = { id: 101, email: 'staff@example.test', roles: ['ADMIN'] };
const author = { id: 102, email: 'auteur@example.test', roles: ['VOLUNTEERS'] };
const other = { id: 103, email: 'autre@example.test', roles: ['VOLUNTEERS'] };

const body = (text = 'Le bouton Enregistrer ne répond plus sur la page Bénévoles') => ({
  kind: FeedbackKind.BUG,
  body: text,
});

async function setup() {
  const db = new PGlite();
  await db.exec(PEOPLE);
  for (const statement of FEEDBACK_SCHEMA) await db.exec(statement);
  const query = async (statement: string, parameters: unknown[] = []) =>
    (await db.query(statement, parameters)).rows;
  const dataSource = {
    query,
    transaction: async (run: (manager: { query: typeof query }) => Promise<unknown>) => {
      await db.exec('BEGIN');
      try {
        const value = await run({ query });
        await db.exec('COMMIT');
        return value;
      } catch (error) {
        await db.exec('ROLLBACK');
        throw error;
      }
    },
  } as unknown as DataSource;
  const rights = {
    effective: async (_id: number, roles: string[]) =>
      roles.includes('ADMIN')
        ? {
            FEEDBACK: {
              module: 'FEEDBACK',
              level: 'MANAGE',
              scope: 'ALL',
              pairs: [{ level: 'MANAGE', scope: 'ALL' }],
              sources: ['ROLE:ADMIN'],
            },
          }
        : {},
  } as unknown as AccessRightsService;
  // Aucune adresse de notification configurée : les envois sont des non-opérations, donc les
  // tests ne parlent à aucun serveur de mail.
  const config = { get: () => undefined } as unknown as ConfigService;
  const attachments = new FeedbackAttachmentsService(dataSource);
  return { db, service: new FeedbackService(dataSource, rights, attachments, config), attachments };
}

describe('Migration du module Signaler / Suggérer', () => {
  it('crée les quatre tables et se rejoue sans erreur', async () => {
    const db = new PGlite();
    try {
      await db.exec(PEOPLE);
      const runner = {
        query: async (statement: string, parameters: unknown[] = []) =>
          (await db.query(statement, parameters)).rows,
      } as unknown as QueryRunner;
      await new CreateFeedback1793600000000().up(runner);
      await new CreateFeedback1793600000000().up(runner);
      const tables = (
        await db.query<{ table_name: string }>(
          `SELECT table_name FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name LIKE 'feedback_%' ORDER BY 1`,
        )
      ).rows.map((row) => row.table_name);
      expect(tables).toEqual([
        'feedback_attachments',
        'feedback_events',
        'feedback_reports',
        'feedback_votes',
      ]);
    } finally {
      await db.close();
    }
  });

  it('refuse la descente quand des signalements existent', async () => {
    const { db, service } = await setup();
    try {
      await service.create(author, body(), '10.0.0.1');
      const runner = {
        query: async (statement: string, parameters: unknown[] = []) =>
          (await db.query(statement, parameters)).rows,
      } as unknown as QueryRunner;
      await expect(new CreateFeedback1793600000000().down(runner)).rejects.toThrow(
        /signalements sont enregistrés/,
      );
    } finally {
      await db.close();
    }
  });
});

describe('Création d’un signalement', () => {
  it('rend une référence courte et laisse un événement de création', async () => {
    const { db, service } = await setup();
    try {
      const created = await service.create(author, body(), '10.0.0.1');
      expect(created.ref).toMatch(/^A\d+$/);
      const events = (await db.query<{ type: string; to_status: string }>(
        'SELECT type, to_status FROM feedback_events WHERE report_id = $1',
        [created.id],
      )).rows;
      expect(events).toEqual([{ type: 'CREATED', to_status: 'NEW' }]);
    } finally {
      await db.close();
    }
  });

  it('exige une adresse de réponse sans compte, et l’accepte avec un compte', async () => {
    const { db, service } = await setup();
    try {
      await expect(service.create(null, body(), '10.0.0.2')).rejects.toThrow(
        /adresse de réponse/,
      );
      const created = await service.create(
        null,
        { ...body(), replyEmail: 'famille@example.test' },
        '10.0.0.2',
      );
      expect(created.id).toBeGreaterThan(0);
    } finally {
      await db.close();
    }
  });

  it('ignore un envoi dont le champ piège est rempli, sans rien enregistrer', async () => {
    const { db, service } = await setup();
    try {
      const created = await service.create(
        author,
        { ...body(), website: 'https://robot.example' },
        '10.0.0.3',
      );
      expect(created).toEqual({ id: 0, ref: '' });
      const count = (await db.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM feedback_reports',
      )).rows;
      expect(count[0].n).toBe(0);
    } finally {
      await db.close();
    }
  });

  it('plafonne à dix envois par heure et par compte', async () => {
    const { db, service } = await setup();
    try {
      for (let n = 0; n < 10; n++) await service.create(author, body(), '10.0.0.4');
      await expect(service.create(author, body(), '10.0.0.4')).rejects.toBeInstanceOf(
        HttpException,
      );
      // Un autre compte n'est pas concerné par ce plafond.
      await expect(service.create(other, body(), '10.0.0.4')).resolves.toBeTruthy();
    } finally {
      await db.close();
    }
  });
});

describe('Mes signalements et détail', () => {
  it('ne montre à chacun que les siens', async () => {
    const { db, service } = await setup();
    try {
      await service.create(author, body('Le premier signalement de l’auteur est ici'), '10.0.0.5');
      await service.create(other, body('Un autre signalement, écrit par quelqu’un d’autre'), '10.0.0.6');
      const mine = await service.mine(author.id);
      expect(mine).toHaveLength(1);
      expect(mine[0].mine).toBe(true);
    } finally {
      await db.close();
    }
  });

  it('réserve le détail à l’auteur et à l’administration', async () => {
    const { db, service } = await setup();
    try {
      const created = await service.create(author, body(), '10.0.0.7');
      await expect(service.detail(author.id, author.roles, created.id)).resolves.toMatchObject({
        ref: created.ref,
      });
      await expect(service.detail(staff.id, staff.roles, created.id)).resolves.toMatchObject({
        ref: created.ref,
      });
      await expect(service.detail(other.id, other.roles, created.id)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    } finally {
      await db.close();
    }
  });

  it('ne montre le contexte technique qu’à l’administration', async () => {
    const { db, service } = await setup();
    try {
      const created = await service.create(
        author,
        { ...body(), context: { browser: 'Chrome 141', module: 'VOLUNTEER_DIRECTORY' } },
        '10.0.0.8',
      );
      const asAuthor = await service.detail(author.id, author.roles, created.id);
      expect(asAuthor.context).toEqual({});
      const asStaff = await service.detail(staff.id, staff.roles, created.id);
      expect(asStaff.context.browser).toBe('Chrome 141');
    } finally {
      await db.close();
    }
  });
});

describe('Traitement par l’administration', () => {
  it('change l’état, écrit la réponse et laisse un événement par changement', async () => {
    const { db, service } = await setup();
    try {
      const created = await service.create(author, body(), '10.0.0.9');
      const updated = await service.update(staff, created.id, {
        status: FeedbackStatus.FIXED,
        reply: 'Corrigé dans la version du 30/12.',
      });
      expect(updated.statusLabel).toBe('Corrigé');
      const report = (await db.query<{ admin_reply: string; closed_at: Date | null }>(
        'SELECT admin_reply, closed_at FROM feedback_reports WHERE id = $1',
        [created.id],
      )).rows[0];
      expect(report.admin_reply).toBe('Corrigé dans la version du 30/12.');
      expect(report.closed_at).not.toBeNull();
      const types = (await db.query<{ type: string }>(
        'SELECT type FROM feedback_events WHERE report_id = $1 ORDER BY id',
        [created.id],
      )).rows.map((row) => row.type);
      expect(types).toEqual(['CREATED', 'STATUS', 'REPLY']);
    } finally {
      await db.close();
    }
  });

  it('refuse le traitement à qui n’a pas le droit de modifier', async () => {
    const { db, service } = await setup();
    try {
      const created = await service.create(author, body(), '10.0.0.10');
      await expect(
        service.update(author, created.id, { status: FeedbackStatus.FIXED }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    } finally {
      await db.close();
    }
  });

  it('exige au moins un changement', async () => {
    const { db, service } = await setup();
    try {
      const created = await service.create(author, body(), '10.0.0.11');
      await expect(service.update(staff, created.id, {})).rejects.toThrow(/Rien à enregistrer/);
    } finally {
      await db.close();
    }
  });
});

describe('Suggestions et votes', () => {
  const suggestion = (text = 'Dupliquer une mission sur plusieurs jours') => ({
    kind: FeedbackKind.SUGGESTION,
    body: text,
  });

  it('ajoute et retire un +1, et le compteur suit les votes réels', async () => {
    const { db, service } = await setup();
    try {
      const created = await service.create(author, suggestion(), '10.0.0.12');
      const first = await service.toggleVote(other.id, created.id);
      expect(first).toEqual({ voted: true, voteCount: 1 });
      const second = await service.toggleVote(other.id, created.id);
      expect(second).toEqual({ voted: false, voteCount: 0 });
    } finally {
      await db.close();
    }
  });

  it('ne vote que sur une suggestion', async () => {
    const { db, service } = await setup();
    try {
      const created = await service.create(author, body(), '10.0.0.13');
      await expect(service.toggleVote(other.id, created.id)).rejects.toThrow(
        /Seules les suggestions/,
      );
    } finally {
      await db.close();
    }
  });

  it('ne montre jamais l’auteur d’une suggestion, mais montre son propre vote', async () => {
    const { db, service } = await setup();
    try {
      const created = await service.create(author, suggestion(), '10.0.0.14');
      await service.toggleVote(other.id, created.id);
      const list = await service.suggestions(other.id);
      expect(list).toHaveLength(1);
      expect(list[0].reporterName).toBe('');
      expect(list[0].reporterEmail).toBe('');
      expect(list[0].votedByMe).toBe(true);
      expect(list[0].statusLabel).toBe('À l’étude');
    } finally {
      await db.close();
    }
  });
});

describe('Tableau de suivi', () => {
  it('filtre par statut et compte les nouveaux', async () => {
    const { db, service } = await setup();
    try {
      const first = await service.create(author, body(), '10.0.0.15');
      await service.create(other, body('Un second signalement, sur une autre page'), '10.0.0.16');
      await service.update(staff, first.id, { status: FeedbackStatus.IN_PROGRESS });
      const all = await service.list(staff.id, {});
      expect(all.total).toBe(2);
      expect(all.newCount).toBe(1);
      const inProgress = await service.list(staff.id, { status: FeedbackStatus.IN_PROGRESS });
      expect(inProgress.rows.map((row) => row.ref)).toEqual([first.ref]);
      const searched = await service.list(staff.id, { search: 'autre page' });
      expect(searched.total).toBe(1);
    } finally {
      await db.close();
    }
  });
});

const pngBytes = () => Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(24)]);
const jpegBytes = () => Buffer.concat([Buffer.from([255, 216, 255, 224]), Buffer.alloc(24)]);
const dataUrl = (mime: string, bytes: Buffer) => `data:${mime};base64,${bytes.toString('base64')}`;

describe('Capture jointe', () => {
  it('accepte un PNG, le garde en base et ne le sert qu’à l’auteur et à l’administration', async () => {
    const { db, service } = await setup();
    try {
      const created = await service.create(
        author,
        { ...body(), screenshot: dataUrl('image/png', pngBytes()) },
        '10.0.1.1',
      );
      const detail = await service.detail(author.id, author.roles, created.id);
      expect(detail.screenshot).toMatchObject({ mimeType: 'image/png' });
      const file = await service.screenshot(author.id, author.roles, created.id);
      expect(file.mimeType).toBe('image/png');
      expect(file.content.subarray(0, 4).toString('hex')).toBe('89504e47');
      await expect(service.screenshot(staff.id, staff.roles, created.id)).resolves.toBeTruthy();
      await expect(service.screenshot(other.id, other.roles, created.id)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    } finally {
      await db.close();
    }
  });

  it('refuse un fichier dont la signature ne correspond pas au type annoncé', async () => {
    const { db, service } = await setup();
    try {
      await expect(
        service.create(
          author,
          { ...body(), screenshot: dataUrl('image/png', jpegBytes()) },
          '10.0.1.2',
        ),
      ).rejects.toThrow(/pas une image PNG/);
      const count = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM feedback_reports')).rows;
      expect(count[0].n).toBe(0);
    } finally {
      await db.close();
    }
  });

  it('refuse une capture au-delà de cinq mégaoctets', async () => {
    const { db, service } = await setup();
    try {
      const tooBig = Buffer.concat([pngBytes(), Buffer.alloc(5 * 1024 * 1024)]);
      await expect(
        service.create(author, { ...body(), screenshot: dataUrl('image/png', tooBig) }, '10.0.1.3'),
      ).rejects.toThrow(/5 Mo/);
    } finally {
      await db.close();
    }
  });
});

describe('Fin du rassemblement', () => {
  it('efface tout pour qui a le niveau Gérer, et rien pour les autres', async () => {
    const { db, service } = await setup();
    try {
      await service.create(
        author,
        { ...body(), screenshot: dataUrl('image/png', pngBytes()) },
        '10.0.2.1',
      );
      await expect(service.purgeAll(author)).rejects.toBeInstanceOf(ForbiddenException);
      const result = await service.purgeAll(staff);
      expect(result.deleted).toBe(1);
      for (const table of ['feedback_reports', 'feedback_attachments', 'feedback_events', 'feedback_votes']) {
        const rows = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows;
        expect(rows[0].n).toBe(0);
      }
    } finally {
      await db.close();
    }
  });
});
