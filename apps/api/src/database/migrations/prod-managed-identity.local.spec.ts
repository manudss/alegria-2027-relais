import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { ProdManagedIdentity1792200000000 } from './1792200000000-ProdManagedIdentity';

// Fixtures uniquement : identifiants, empreintes et fiches fictifs.
const snapshot = `SELECT u.id, u.email, u."passwordHash", u."isActive", r.code AS role, v.id AS volunteer
  FROM public.users u LEFT JOIN public.user_roles ur ON ur.user_id = u.id
  LEFT JOIN public.roles r ON r.id = ur.role_id
  LEFT JOIN public.volunteers v ON v.user_id = u.id ORDER BY u.id, r.code, v.id`;

async function withFixture(callback: (db: PGlite, run: { query: (sql: string, params?: unknown[]) => Promise<unknown[]> }) => Promise<void>) {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE public.users (id int PRIMARY KEY, email text UNIQUE, "passwordHash" text NOT NULL, "isActive" bool NOT NULL);
      CREATE TABLE public.roles (id int PRIMARY KEY, code text);
      CREATE TABLE public.user_roles (user_id int REFERENCES public.users, role_id int REFERENCES public.roles);
      CREATE TABLE public.volunteers (id int PRIMARY KEY, user_id int REFERENCES public.users, "firstName" text);
      INSERT INTO public.users VALUES (42,'historique@example.invalid','fixture-hash',true),(43,'second@example.invalid','fixture-hash',true);
      INSERT INTO public.roles VALUES (1,'ADMIN'),(2,'ANIMATOR');
      INSERT INTO public.user_roles VALUES (42,1),(43,2);
      INSERT INTO public.volunteers VALUES (9,42,'Fiction');
    `);
    const run = { query: async (sql: string, params?: unknown[]) => (await db.query(sql, params)).rows };
    await callback(db, run);
  } finally {
    await db.close();
  }
}

const migration = new ProdManagedIdentity1792200000000();

describe('Identité managée prod : migration additive sur base peuplée', () => {
  it('ajoute deux colonnes nullables sans toucher aux comptes, rôles ni fiches', () => withFixture(async (db, run) => {
    const before = (await db.query(snapshot)).rows;
    await migration.up(run as never);
    expect((await db.query(snapshot)).rows).toEqual(before);
    const columns = (await db.query(`SELECT column_name, is_nullable FROM information_schema.columns
      WHERE table_schema='public' AND table_name='users' AND column_name IN ('neon_auth_id','neon_auth_issuer') ORDER BY column_name`)).rows;
    expect(columns).toEqual([
      { column_name: 'neon_auth_id', is_nullable: 'YES' },
      { column_name: 'neon_auth_issuer', is_nullable: 'YES' },
    ]);
    // La connexion historique reste utilisable : l'empreinte reste obligatoire.
    expect((await db.query(`SELECT is_nullable FROM information_schema.columns
      WHERE table_schema='public' AND table_name='users' AND column_name='passwordHash'`)).rows).toEqual([{ is_nullable: 'NO' }]);
    expect((await db.query('SELECT neon_auth_id, neon_auth_issuer FROM public.users ORDER BY id')).rows)
      .toEqual([{ neon_auth_id: null, neon_auth_issuer: null }, { neon_auth_id: null, neon_auth_issuer: null }]);
  }));

  it('n’accepte qu’un appariement complet et unique, jamais un demi-rattachement', () => withFixture(async (db, run) => {
    await migration.up(run as never);
    const issuer = 'https://ep-fiction-prod.neonauth.eu-west-1.aws.neon.tech/allegria_prod_fiction/auth';
    await expect(db.query('UPDATE public.users SET neon_auth_id=$1 WHERE id=42', ['subject-fiction']))
      .rejects.toMatchObject({ code: '23514' });
    await expect(db.query('UPDATE public.users SET neon_auth_issuer=$1 WHERE id=42', [issuer]))
      .rejects.toMatchObject({ code: '23514' });
    await expect(db.query('UPDATE public.users SET neon_auth_id=$1, neon_auth_issuer=$2 WHERE id=42', ['  ', issuer]))
      .rejects.toMatchObject({ code: '23514' });
    await db.query('UPDATE public.users SET neon_auth_id=$1, neon_auth_issuer=$2 WHERE id=42', ['subject-fiction', issuer]);
    await expect(db.query('UPDATE public.users SET neon_auth_id=$1, neon_auth_issuer=$2 WHERE id=43', ['subject-fiction', issuer]))
      .rejects.toMatchObject({ code: '23505' });
    // Un même sujet sur un autre issuer reste un compte distinct.
    await db.query('UPDATE public.users SET neon_auth_id=$1, neon_auth_issuer=$2 WHERE id=43', ['subject-fiction', `${issuer}-autre`]);
    expect((await db.query('SELECT id, neon_auth_id FROM public.users ORDER BY id')).rows)
      .toEqual([{ id: 42, neon_auth_id: 'subject-fiction' }, { id: 43, neon_auth_id: 'subject-fiction' }]);
  }));

  it('refuse de retirer le schéma tant qu’un compte est rattaché, puis le retire proprement', () => withFixture(async (db, run) => {
    const before = (await db.query(snapshot)).rows;
    await migration.up(run as never);
    await db.query(`UPDATE public.users SET neon_auth_id='subject-fiction',
      neon_auth_issuer='https://ep-fiction-prod.neonauth.eu-west-1.aws.neon.tech/allegria_prod_fiction/auth' WHERE id=42`);
    await expect(migration.down(run as never)).rejects.toThrow('rattachés');
    await db.query('UPDATE public.users SET neon_auth_id=NULL, neon_auth_issuer=NULL WHERE id=42');
    await migration.down(run as never);
    expect((await db.query(snapshot)).rows).toEqual(before);
    expect((await db.query(`SELECT count(*)::int AS n FROM information_schema.columns
      WHERE table_schema='public' AND table_name='users' AND column_name LIKE 'neon_auth_%'`)).rows).toEqual([{ n: 0 }]);
    expect((await db.query(`SELECT count(*)::int AS n FROM information_schema.table_constraints
      WHERE table_name='users' AND constraint_name IN ('UQ_users_managed_identity','CHK_users_managed_identity_pair')`)).rows)
      .toEqual([{ n: 0 }]);
  }));
});
