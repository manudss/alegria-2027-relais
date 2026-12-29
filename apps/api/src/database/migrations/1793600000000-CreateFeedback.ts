import type { MigrationInterface, QueryRunner } from 'typeorm';
import { FEEDBACK_SCHEMA } from '../feedback.schema';

const ROLE_PATTERN = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * Module Signaler / Suggérer : quatre tables (signalements, capture, votes, historique).
 *
 * Le DDL vit dans `feedback.schema.ts`, que les tests rejouent sur une base en mémoire : une
 * seule source, donc pas de dérive entre la migration et ce que l'API attend.
 *
 * Les droits du rôle applicatif sont accordés à la suite, comme pour les listes de diffusion :
 * sur la préprod servie, l'API n'est pas propriétaire des tables et sans ce GRANT l'écran
 * répondrait « permission denied ». Sans ALEGRIA_APP_DB_ROLE, cette partie ne fait rien.
 */
export class CreateFeedback1793600000000 implements MigrationInterface {
  name = 'CreateFeedback1793600000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const statement of FEEDBACK_SCHEMA) await queryRunner.query(statement);

    const role = (process.env.ALEGRIA_APP_DB_ROLE ?? '').trim();
    if (!role) return;
    if (!ROLE_PATTERN.test(role)) throw new Error(`Nom de rôle applicatif invalide : ${role}`);
    const known = await queryRunner.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
    if (!known.length) throw new Error(`Rôle applicatif introuvable : ${role}`);

    for (const table of [
      'feedback_reports',
      'feedback_attachments',
      'feedback_votes',
      'feedback_events',
    ]) {
      await queryRunner.query(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.${table} TO "${role}"`,
      );
    }
    // La référence courte est tirée d'une séquence : sans ce droit, l'envoi échouerait.
    await queryRunner.query(`GRANT USAGE, SELECT ON SEQUENCE public.feedback_ref_seq TO "${role}"`);
    for (const table of ['feedback_reports', 'feedback_attachments', 'feedback_events']) {
      const sequences = (await queryRunner.query(
        `SELECT pg_get_serial_sequence($1, a.attname) AS sequence
           FROM pg_attribute a
          WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped`,
        [`public.${table}`],
      )) as { sequence: string | null }[];
      for (const { sequence } of sequences) {
        if (!sequence) continue;
        await queryRunner.query(`GRANT USAGE, SELECT ON SEQUENCE ${sequence} TO "${role}"`);
      }
    }
  }

  /** Descente refusée dès qu'un signalement existe : rien ne se perd sans décision explicite. */
  async down(queryRunner: QueryRunner): Promise<void> {
    const existing = await queryRunner.query(
      'SELECT 1 FROM public.feedback_reports LIMIT 1',
    );
    if (existing.length) {
      throw new Error('Des signalements sont enregistrés; les effacer avant de retirer les tables');
    }
    await queryRunner.query('DROP TABLE IF EXISTS public.feedback_events');
    await queryRunner.query('DROP TABLE IF EXISTS public.feedback_votes');
    await queryRunner.query('DROP TABLE IF EXISTS public.feedback_attachments');
    await queryRunner.query('DROP TABLE IF EXISTS public.feedback_reports');
    await queryRunner.query('DROP SEQUENCE IF EXISTS public.feedback_ref_seq');
  }
}
