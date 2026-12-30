import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Droits du rôle applicatif sur toutes les tables existantes.
 *
 * Plusieurs migrations créent leurs tables avec le rôle de migration sans accorder l'API, qui
 * tourne avec un rôle distinct sur la préprod servie et sur la production. Les droits ont été
 * ajoutés table par table au fil des besoins, et trois familles sont restées dehors :
 * `volunteers`, `volunteer_teams`, `volunteer_audit_logs` et `neon_magic_mail_attempt`. En
 * préprod, cela donnait un 500 à la création d'un bénévole et un 503 sur le lien de connexion,
 * alors que la validation et le fournisseur d'authentification allaient bien : la seule erreur
 * était `permission denied for table ...`.
 *
 * Cette migration balaie ce qui existe au lieu d'énumérer des noms : une pile recréée de zéro
 * converge sans geste manuel, et une table oubliée plus tard est rattrapée au passage suivant.
 * Elle ne crée ni ne supprime rien d'autre.
 *
 * Le rôle est nommé par ALEGRIA_APP_DB_ROLE ; sans cette variable (base où l'application est
 * propriétaire de ses tables), elle ne fait rien. Rejouable : un GRANT répété ne change rien.
 */
const ROLE_PATTERN = /^[a-z_][a-z0-9_]{0,62}$/;

/** Tables de service que l'API n'a aucune raison de lire ni d'écrire. */
const SKIP = new Set(['migrations', 'typeorm_metadata']);

export class GrantAppRoleAllTables1793800000000 implements MigrationInterface {
  name = 'GrantAppRoleAllTables1793800000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const role = (process.env.ALEGRIA_APP_DB_ROLE ?? '').trim();
    if (!role) return;
    if (!ROLE_PATTERN.test(role)) throw new Error(`Nom de rôle applicatif invalide : ${role}`);

    const known = await queryRunner.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
    if (!known.length) throw new Error(`Rôle applicatif introuvable : ${role}`);

    // L'API doit pouvoir résoudre les noms d'objets du schéma avant tout droit de table.
    await queryRunner.query(`GRANT USAGE ON SCHEMA public TO "${role}"`);

    const tables = (await queryRunner.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
    )) as { tablename: string }[];

    for (const { tablename } of tables) {
      if (SKIP.has(tablename)) continue;
      await queryRunner.query(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."${tablename}" TO "${role}"`,
      );

      // Un INSERT échoue en 42501 sans USAGE sur la séquence, même table accordée.
      const sequences = (await queryRunner.query(
        `SELECT pg_get_serial_sequence($1, a.attname) AS sequence
           FROM pg_attribute a
          WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped`,
        [`public.${tablename}`],
      )) as { sequence: string | null }[];
      for (const { sequence } of sequences) {
        if (!sequence) continue;
        await queryRunner.query(`GRANT USAGE, SELECT ON SEQUENCE ${sequence} TO "${role}"`);
      }
    }
  }

  /** Aucune descente ne retire des droits peut-être nécessaires à l'application en service. */
  async down(): Promise<void> {
    await Promise.resolve();
  }
}
