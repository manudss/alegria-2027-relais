import { PGlite } from '@electric-sql/pglite';
import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { UsersService } from './users.service';

/**
 * Données fictives : les commissions cochées à la création d'un bénévole doivent
 * réellement l'inscrire dans les équipes, sinon les droits de commission ne
 * s'appliquent pas (c'est ce qui a été perdu puis restauré le 30/12/2026).
 */
describe('UsersService.addVolunteer et les commissions', () => {
  async function serviceWithDb() {
    const db = new PGlite();
    await db.exec(`
      CREATE TABLE volunteers(
        id serial PRIMARY KEY,
        "firstName" text,
        "lastName" text,
        email text,
        phone text,
        user_id int
      );
      CREATE TABLE volunteer_teams(id int PRIMARY KEY, name text, code text, organization_kind text, "isActive" bool);
      CREATE TABLE volunteer_team_memberships(
        volunteer_id int,
        volunteer_team_id int,
        "startAt" date,
        "endAt" date
      );
      INSERT INTO volunteer_teams VALUES
        (150,'Commission finances (recette)','ORG_FINANCES','COMMISSION',true),
        (157,'Sous-commission comptabilite (recette)','ORG_FINANCES_COMPTA','SUB_COMMISSION',true);
    `);
    const manager = {
      query: async (q: string, p: unknown[] = []) => (await db.query(q, p as never[])).rows,
    };
    const repository = {
      manager: {
        transaction: async (fn: (m: typeof manager) => Promise<unknown>) => {
          await db.exec('BEGIN');
          try {
            const out = await fn(manager);
            await db.exec('COMMIT');
            return out;
          } catch (e) {
            await db.exec('ROLLBACK');
            throw e;
          }
        },
      },
    };
    const svc = new (UsersService as any)(repository, {}, {}) as UsersService;
    return { db, svc };
  }

  it('inscrit le bénévole dans les commissions cochées', async () => {
    const { db, svc } = await serviceWithDb();
    try {
      const created = await svc.addVolunteer({
        firstName: 'Recette',
        lastName: 'Commissions',
        teamIds: [150, 157],
      });
      const rows = await db.query<{ volunteer_team_id: number }>(
        `SELECT volunteer_team_id FROM volunteer_team_memberships WHERE volunteer_id = $1 ORDER BY volunteer_team_id`,
        [created.volunteerId],
      );
      expect(rows.rows.map((r) => Number(r.volunteer_team_id))).toEqual([150, 157]);
    } finally {
      await db.close();
    }
  });

  it('ne crée aucune inscription quand aucune commission n’est cochée', async () => {
    const { db, svc } = await serviceWithDb();
    try {
      const created = await svc.addVolunteer({ firstName: 'Sans', lastName: 'Commission' });
      const rows = await db.query(`SELECT volunteer_id FROM volunteer_team_memberships WHERE volunteer_id = $1`, [
        created.volunteerId,
      ]);
      expect(rows.rows).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it('refuse une commission inconnue et n’inscrit rien', async () => {
    const { db, svc } = await serviceWithDb();
    try {
      await expect(
        svc.addVolunteer({ firstName: 'Mauvaise', lastName: 'Commission', teamIds: [999] }),
      ).rejects.toBeInstanceOf(BadRequestException);
      const volunteers = await db.query(`SELECT id FROM volunteers`);
      expect(volunteers.rows).toEqual([]);
    } finally {
      await db.close();
    }
  });
});
