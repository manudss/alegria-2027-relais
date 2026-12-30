import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { AccessRightsService } from './access-rights.service';

/** Données fictives : prouve les bornes de « Mon équipe » sur de vraies lignes (en cours, passée, future, équipe archivée, type archivé ; équipe sans type gardée). */
describe('volunteerIdsForScopes OWN_TEAM sur données', () => {
  it('ne garde que équipes et types actifs, affectations en cours (fin incluse)', async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        CREATE TABLE volunteers(id int PRIMARY KEY, user_id int);
        CREATE TABLE volunteer_team_types(id int PRIMARY KEY, code text, "isActive" bool);
        CREATE TABLE volunteer_teams(id int PRIMARY KEY, type_id int, "isActive" bool, code text, organization_kind text);
        CREATE TABLE volunteer_team_memberships(volunteer_id int, volunteer_team_id int, "startAt" date, "endAt" date);
        INSERT INTO volunteers VALUES (1,100),(2,NULL),(3,NULL),(4,NULL),(5,NULL),(6,NULL),(7,NULL),(8,NULL),(9,NULL),(10,NULL);
        INSERT INTO volunteer_team_types VALUES (1,'A',true),(2,'B',false);
        INSERT INTO volunteer_teams(id, type_id, "isActive", code, organization_kind) VALUES
          (10,1,true,'TEAM-10',NULL),(11,1,false,'TEAM-11',NULL),(12,2,true,'TEAM-12',NULL),(13,NULL,true,'TEAM-13',NULL);
        -- équipe 10 (active) : moi + coéquipiers
        INSERT INTO volunteer_team_memberships VALUES
          (1,10,NULL,NULL),
          (2,10,CURRENT_DATE - 5, CURRENT_DATE + 5),
          (3,10,CURRENT_DATE - 30, CURRENT_DATE - 1),
          (4,10,CURRENT_DATE + 1, CURRENT_DATE + 30),
          (5,10,CURRENT_DATE - 3, CURRENT_DATE),
          (6,10,CURRENT_DATE, NULL);
        -- équipe archivée 11 et équipe de type archivé 12 : moi dedans aussi
        INSERT INTO volunteer_team_memberships VALUES (1,11,NULL,NULL),(7,11,NULL,NULL),(1,12,NULL,NULL),(8,12,NULL,NULL);
        -- équipe active sans type : compte (un type absent n'est pas un type archivé)
        INSERT INTO volunteer_team_memberships VALUES (1,13,NULL,NULL),(10,13,NULL,NULL);
        -- bénévole 9 : aucune équipe
      `);
      const svc = new (AccessRightsService as any)({
        query: async (q: string, params: unknown[] = []) => (await db.query(q, params as never[])).rows,
      }) as AccessRightsService;
      expect(await svc.volunteerIdsForScopes(100, ['SELF'])).toEqual([1]);
      expect(await svc.volunteerIdsForScopes(100, ['OWN_TEAM'])).toEqual([1, 2, 5, 6, 10]);
      expect(await svc.volunteerIdsForScopes(999, ['OWN_TEAM'])).toEqual([]);
    } finally {
      await db.close();
    }
  });
});

describe('droit de modifier sa commission', () => {
  it('accorde modifier sur ses commissions a un responsable, et rien de plus', async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        CREATE TABLE volunteers(id int PRIMARY KEY, user_id int);
        CREATE TABLE volunteer_team_types(id int PRIMARY KEY, code text, "isActive" bool);
        CREATE TABLE volunteer_teams(id int PRIMARY KEY, type_id int, "isActive" bool, code text, organization_kind text);
        CREATE TABLE volunteer_team_memberships(volunteer_id int, volunteer_team_id int,
          "startAt" date, "endAt" date, role text);
        CREATE TABLE access_rules(subject_kind text, subject_key text, module text,
          level text, scope text);
        CREATE TABLE access_overrides(id int PRIMARY KEY, user_id int, module text,
          level text, scope text, expires_at timestamptz);
        INSERT INTO volunteers VALUES (1,100),(2,101),(3,102);
        INSERT INTO volunteer_team_types VALUES (1,'A',true);
        INSERT INTO volunteer_teams(id, type_id, "isActive", code, organization_kind) VALUES
          (10,1,true,'COMMISSION-10','COMMISSION'),(11,1,true,'COMMISSION-11','COMMISSION');
        -- 100 est responsable de la commission 10, simple membre de la 11.
        -- 101 est responsable d une commission terminee : aucun droit.
        -- 102 n a aucune appartenance.
        INSERT INTO volunteer_team_memberships VALUES
          (1,10,NULL,NULL,'Responsable de commission'),
          (1,11,NULL,NULL,'Membre'),
          (2,11,CURRENT_DATE - 30, CURRENT_DATE - 1,'Responsable');
      `);
      const svc = new (AccessRightsService as any)({
        query: async (q: string, params: unknown[] = []) =>
          (await db.query(q, params as never[])).rows,
      }) as AccessRightsService;

      const responsable = await svc.effective(100, ['VOLUNTEER']);
      expect(responsable['OPERATIONAL_TEAMS']).toMatchObject({ level: 'EDIT', scope: 'OWN_TEAM' });
      expect(await svc.responsableTeamIds(100)).toEqual([10]);

      expect((await svc.effective(101, ['VOLUNTEER']))['OPERATIONAL_TEAMS']).toBeUndefined();
      expect((await svc.effective(102, ['VOLUNTEER']))['OPERATIONAL_TEAMS']).toBeUndefined();
    } finally {
      await db.close();
    }
  });
});
