import type { MigrationInterface, QueryRunner } from 'typeorm';
import { FIRST_ACCESS_SCHEMA } from '../../app/core/first-access/first-access.schema';

const ROLE_PATTERN = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * Premiere connexion benevole : jetons a usage unique et modeles de courriel.
 *
 * Le DDL vit dans `first-access.schema.ts`, que les tests rejouent sur une base
 * en memoire : une seule source, donc pas de derive.
 */
export class FirstAccessAndMailTemplates1793900000000 implements MigrationInterface {
  name = 'FirstAccessAndMailTemplates1793900000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const statement of FIRST_ACCESS_SCHEMA) await queryRunner.query(statement);

    const role = (process.env.ALEGRIA_APP_DB_ROLE ?? '').trim();
    if (!role) return;
    if (!ROLE_PATTERN.test(role)) throw new Error(`Nom de rôle applicatif invalide : ${role}`);
    const known = await queryRunner.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
    if (!known.length) throw new Error(`Rôle applicatif introuvable : ${role}`);

    for (const table of ['first_access_tokens', 'mail_templates']) {
      await queryRunner.query(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.${table} TO "${role}"`,
      );
    }
    await queryRunner.query(
      `GRANT USAGE, SELECT ON SEQUENCE public.first_access_tokens_id_seq TO "${role}"`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS public.first_access_tokens');
    await queryRunner.query('DROP TABLE IF EXISTS public.mail_templates');
  }
}
