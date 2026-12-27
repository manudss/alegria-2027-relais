import { ServiceUnavailableException } from '@nestjs/common';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it, vi } from 'vitest';
import { NeonAuth } from './neon-auth';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

// Fixtures uniquement : identifiants, empreintes et fiches fictifs.
const profileEnv: Record<string, string> = {
  ALEGRIA_PROD_AUTH_BRANCH: 'br-fiction-prod',
  ALEGRIA_PROD_AUTH_ENDPOINT: 'ep-fiction-prod',
  ALEGRIA_PROD_AUTH_DATABASE: 'allegria_prod_fiction',
  ALEGRIA_PROD_AUTH_RUNTIME_ROLE: 'fiction_runtime',
  ALEGRIA_PROD_AUTH_MIGRATION_ROLE: 'fiction_migrator',
  ALEGRIA_PROD_AUTH_ORIGIN: 'https://fiction.example.invalid',
  ALEGRIA_PROD_AUTH_ISSUER: 'https://ep-fiction-prod.neonauth.eu-west-1.aws.neon.tech/allegria_prod_fiction/auth',
  ALEGRIA_PRODUCTION_STRICT_DB: 'true',
  DATABASE_URL: 'postgresql://fiction_runtime:placeholder@ep-fiction-prod.eu-west-1.aws.neon.tech/allegria_prod_fiction?sslmode=verify-full',
};

async function withFixture(callback: (db: PGlite, controller: UsersController) => Promise<void>) {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE users (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email text UNIQUE, "isActive" bool, "passwordHash" text NOT NULL, neon_auth_issuer text, neon_auth_id text);
      CREATE TABLE volunteers (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id int REFERENCES users, "firstName" text, "lastName" text, email text, phone text);
      CREATE TABLE roles (id int PRIMARY KEY, code text);
      CREATE TABLE user_roles (user_id int, role_id int, PRIMARY KEY (user_id, role_id));
      CREATE TABLE volunteer_applications (id int PRIMARY KEY, "firstName" text, "lastName" text, email text, phone text, status text);
      INSERT INTO roles VALUES (1,'ANIMATOR');
      INSERT INTO volunteer_applications VALUES (5,'Candidature','Fictive','candidature@example.invalid','0600000000','PENDING');
    `);
    // Connexion base attestée simulée : même branche, endpoint, base et rôle que le profil.
    const runner = {
      connect: async () => ({ connection: { stream: { encrypted: true, authorized: true } } }),
      query: async () => [{ database: 'allegria_prod_fiction', loginRole: 'fiction_runtime', branch: 'br-fiction-prod', endpoint: 'ep-fiction-prod' }],
      release: async () => undefined,
    };
    const manager = {
      connection: { createQueryRunner: () => runner },
      transaction: (f: (m: unknown) => unknown) => db.transaction((tx) => f({ query: async (sql: string, params: unknown[]) => (await tx.query(sql, params)).rows })),
    };
    const service = new UsersService({ manager } as never, new NeonAuth());
    await callback(db, new UsersController(service));
  } finally {
    await db.close();
  }
}

/** Fournisseur simulé : seules les routes utilisées par le compte de service. */
function stubProvider(overrides: { emailVerified?: boolean } = {}) {
  const calls: { path: string; body?: Record<string, any> }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const path = url.split('/auth/')[1];
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, body });
    if (path === 'sign-in/email') {
      return new Response(JSON.stringify({ user: { id: 'service', email: 'service@example.invalid' } }),
        { headers: { 'set-cookie': '__Secure-neon-auth.session_token=fiction; Path=/; HttpOnly; Secure' } });
    }
    if (path === 'admin/create-user') {
      return Response.json({ user: { id: `subject-${calls.length}`, email: body.email, emailVerified: overrides.emailVerified ?? true } });
    }
    return Response.json({ success: true });
  }));
  return calls;
}

async function withManagedProfile(callback: () => Promise<void>, service = true) {
  for (const [key, value] of Object.entries(profileEnv)) vi.stubEnv(key, value);
  vi.stubEnv('NEON_AUTH_SERVICE_EMAIL', service ? 'service@example.invalid' : '');
  vi.stubEnv('NEON_AUTH_SERVICE_PASSWORD', service ? 'fixture-only' : '');
  try {
    await callback();
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
}

describe('Compte optionnel d’un bénévole avec identité managée', () => {
  it('sans profil attesté, la création de compte reste celle d’aujourd’hui', () => withFixture(async (db, controller) => {
    const created = await controller.addVolunteer({ firstName: 'Fiction', lastName: 'Simple', email: 'fiction@example.invalid', createAccount: true });
    expect(created).toMatchObject({ userId: 1, provisionalPassword: expect.any(String) });
    expect((await db.query('SELECT count(*)::int AS n FROM users')).rows).toEqual([{ n: 1 }]);
  }));

  it('sans compte de service, rien n’est créé et la fiche est annulée', () => withFixture(async (db, controller) => {
    await withManagedProfile(async () => {
      await expect(controller.addVolunteer({ firstName: 'Fiction', lastName: 'Managée', email: 'manacee@example.invalid', createAccount: true }))
        .rejects.toBeInstanceOf(ServiceUnavailableException);
      // La transaction annule aussi la fiche : aucune ligne orpheline.
      expect((await db.query('SELECT count(*)::int AS n FROM volunteers')).rows).toEqual([{ n: 0 }]);
      expect((await db.query('SELECT count(*)::int AS n FROM users')).rows).toEqual([{ n: 0 }]);

      // Une fiche sans compte reste possible : rien n'est inventé côté identité.
      const sheetOnly = await controller.addVolunteer({ firstName: 'Fiction', lastName: 'Fiche', createAccount: false });
      expect(sheetOnly).toEqual({ volunteerId: expect.any(Number), userId: null, provisionalPassword: null });
      expect((await db.query('SELECT count(*)::int AS n FROM volunteers')).rows).toEqual([{ n: 1 }]);

      // Valider une candidature crée un compte : même fermeture.
      await expect(controller.approveApplication(5)).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect((await db.query(`SELECT status FROM volunteer_applications WHERE id=5`)).rows).toEqual([{ status: 'PENDING' }]);
      expect((await db.query('SELECT count(*)::int AS n FROM users')).rows).toEqual([{ n: 0 }]);
    }, false);
  }));

  it('crée le compte avec e-mail vérifié et le rattache par émetteur et identifiant', () => withFixture(async (db, controller) => {
    await withManagedProfile(async () => {
      const calls = stubProvider();
      const created = await controller.addVolunteer({ firstName: 'Fiction', lastName: 'Managée', email: 'Managee@example.invalid', createAccount: true });
      expect(created).toMatchObject({ userId: 1, provisionalPassword: expect.any(String) });
      expect(calls.map((c) => c.path)).toEqual(['sign-in/email', 'admin/create-user', 'sign-out']);
      expect(calls[1].body).toMatchObject({ email: 'managee@example.invalid', role: 'user', data: { emailVerified: true } });
      expect((await db.query('SELECT neon_auth_issuer, neon_auth_id FROM users')).rows)
        .toEqual([{ neon_auth_issuer: profileEnv.ALEGRIA_PROD_AUTH_ISSUER, neon_auth_id: 'subject-2' }]);
      expect((await db.query('SELECT role_id FROM user_roles')).rows).toEqual([{ role_id: 1 }]);
    });
  }));

  it('retire le compte du fournisseur si la transaction échoue ensuite', () => withFixture(async (db, controller) => {
    await withManagedProfile(async () => {
      const calls = stubProvider();
      await db.exec('DROP TABLE user_roles');
      await expect(controller.addVolunteer({ firstName: 'Fiction', lastName: 'Échec', email: 'echec@example.invalid', createAccount: true })).rejects.toThrow();
      expect(calls.filter((c) => c.path === 'admin/remove-user').map((c) => c.body)).toEqual([{ userId: 'subject-2' }]);
      expect((await db.query('SELECT count(*)::int AS n FROM users')).rows).toEqual([{ n: 0 }]);
    });
  }));

  it('ne conserve pas un compte dont l’e-mail n’est pas vérifié', () => withFixture(async (db, controller) => {
    await withManagedProfile(async () => {
      const calls = stubProvider({ emailVerified: false });
      await expect(controller.approveApplication(5)).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(calls.map((c) => c.path)).toContain('admin/remove-user');
      expect((await db.query('SELECT count(*)::int AS n FROM users')).rows).toEqual([{ n: 0 }]);
    });
  }));

  it('ne rattache jamais un compte existant d’après son seul e-mail', () => withFixture(async (db, controller) => {
    await withManagedProfile(async () => {
      const calls = stubProvider();
      await db.exec(`INSERT INTO users (email, "isActive", "passwordHash") VALUES ('ancien@example.invalid', true, 'x')`);
      await expect(controller.addVolunteer({ firstName: 'Fiction', lastName: 'Ancien', email: 'ancien@example.invalid', createAccount: true }))
        .rejects.toMatchObject({ status: 409 });
      expect(calls).toEqual([]);
    });
  }));
});
