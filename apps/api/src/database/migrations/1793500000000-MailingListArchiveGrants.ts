import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Droits du rôle applicatif sur les tables des choix du membre et des archives.
 *
 * Les deux migrations précédentes (archives, désabonnements) créent leurs tables avec le rôle
 * de migration. Sur la préprod servie, l'API tourne avec un rôle distinct : sans ce GRANT,
 * l'écran des listes répond « permission denied for table » et les archives sont illisibles.
 *
 * Le rôle est nommé par ALEGRIA_APP_DB_ROLE ; sans cette variable (base où l'application est
 * propriétaire de ses tables), la migration ne fait rien. Rejouable : un GRANT répété ne
 * change rien.
 */
const TABLES = ['mailing_list_unsubscriptions', 'mailing_list_archives'];

const ROLE_PATTERN = /^[a-z_][a-z0-9_]{0,62}$/;

export class MailingListArchiveGrants1793500000000 implements MigrationInterface {
  name = 'MailingListArchiveGrants1793500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const role = (process.env.ALEGRIA_APP_DB_ROLE ?? '').trim();
    if (!role) return;
    if (!ROLE_PATTERN.test(role)) throw new Error(`Nom de rôle applicatif invalide : ${role}`);

    const known = await queryRunner.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
    if (!known.length) throw new Error(`Rôle applicatif introuvable : ${role}`);

    for (const table of TABLES) {
      const present = await queryRunner.query('SELECT to_regclass($1) AS relation', [
        `public.${table}`,
      ]);
      if (!present[0]?.relation) continue;
      await queryRunner.query(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.${table} TO "${role}"`,
      );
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

  /** Aucune descente ne retire des droits peut-être nécessaires à l'application en service. */
  async down(): Promise<void> {
    // Les droits accordés restent : les retirer casserait une application en service.
  }
}
