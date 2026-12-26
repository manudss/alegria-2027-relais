import { ServiceUnavailableException } from '@nestjs/common';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it, vi } from 'vitest';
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
  DATABASE_URL: 'postgresql://fiction_runtime:placeholder@ep-fiction-prod-pooler.eu-west-1.aws.neon.tech/allegria_prod_fiction?sslmode=verify-full',
};

async function withFixture(callback: (db: PGlite, controller: UsersController) => Promise<void>) {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE users (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email text UNIQUE, "isActive" bool, "passwordHash" text NOT NULL);
      CREATE TABLE volunteers (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id int REFERENCES users, "firstName" text, "lastName" text, email text, phone text);
      CREATE TABLE roles (id int PRIMARY KEY, code text);
      CREATE TABLE user_roles (user_id int, role_id int, PRIMARY KEY (user_id, role_id));
      CREATE TABLE volunteer_applications (id int PRIMARY KEY, "firstName" text, "lastName" text, email text, phone text, status text);
      INSERT INTO roles VALUES (1,'ANIMATOR');
      INSERT INTO volunteer_applications VALUES (5,'Candidature','Fictive','candidature@example.invalid','0600000000','PENDING');
    `);
    const manager = { transaction: (f: (m: unknown) => unknown) => db.transaction((tx) => f({ query: async (sql: string, params: unknown[]) => (await tx.query(sql, params)).rows })) };
    const service = new UsersService({ manager } as never);
    await callback(db, new UsersController(service));
  } finally {
    await db.close();
  }
}

describe('Compte optionnel d’un bénévole : fermé dès qu’une identité managée est attestée', () => {
  it('sans profil attesté, la création de compte reste celle d’aujourd’hui', () => withFixture(async (db, controller) => {
    const created = await controller.addVolunteer({ firstName: 'Fiction', lastName: 'Simple', email: 'fiction@example.invalid', createAccount: true });
    expect(created).toMatchObject({ userId: 1, provisionalPassword: expect.any(String) });
    expect((await db.query('SELECT count(*)::int AS n FROM users')).rows).toEqual([{ n: 1 }]);
  }));

  it('avec profil attesté, aucun compte local n’est créé et la fiche est annulée', () => withFixture(async (db, controller) => {
    for (const [key, value] of Object.entries(profileEnv)) vi.stubEnv(key, value);
    try {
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
    } finally {
      vi.unstubAllEnvs();
    }
  }));
});
