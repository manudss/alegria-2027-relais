import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';

describe('Production volunteer API contract on an in-memory PostgreSQL fixture', () => {
  it('creates a profile, optionally creates and links an animator, rejects invalid input and rolls back a conflict', async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        CREATE TABLE users (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email text UNIQUE, "isActive" bool, "passwordHash" text NOT NULL);
        CREATE TABLE volunteers (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id int REFERENCES users, "firstName" text, "lastName" text, email text, phone text);
        CREATE TABLE roles(id int PRIMARY KEY, code text);
        CREATE TABLE user_roles(user_id int, role_id int, PRIMARY KEY(user_id, role_id));
        INSERT INTO roles VALUES (1,'ANIMATOR');
      `);
      const svc = new UsersService({ manager: { transaction: (f: any) => db.transaction(tx => f({ query: async (s: string, p: unknown[]) => (await tx.query(s, p)).rows })) } } as any, {} as any);
      const controller = new UsersController(svc);
      const add = (v: Parameters<UsersController['addVolunteer']>[0]) => controller.addVolunteer(v);
      await expect(add({ firstName: ' ' })).rejects.toMatchObject({ status: 400 });
      const basic = await add({ firstName: ' Fiction ', lastName: ' Simple ', createAccount: false });
      expect(basic).toEqual({ volunteerId: 1, userId: null, provisionalPassword: null });
      const withAccount = await add({ firstName: 'Fiction', lastName: 'Compte', email: 'FICTION@example.invalid', createAccount: true });
      expect(withAccount).toMatchObject({ volunteerId: 2, userId: 1, provisionalPassword: expect.any(String) });
      expect((await db.query(`SELECT u.email, v.user_id, r.code FROM volunteers v JOIN users u ON u.id=v.user_id JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id`)).rows).toEqual([{ email: 'fiction@example.invalid', user_id: 1, code: 'ANIMATOR' }]);
      await expect(add({ firstName: 'Duplicate', lastName: 'Fictif', email: 'fiction@example.invalid', createAccount: true })).rejects.toMatchObject({ status: 409 });
      expect((await db.query('SELECT count(*)::int AS n FROM volunteers')).rows).toEqual([{ n: 2 }]);
    } finally { await db.close(); }
  });
});
