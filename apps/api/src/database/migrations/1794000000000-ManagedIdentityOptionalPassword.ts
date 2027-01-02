import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Compte sans empreinte de mot de passe, et identité managée complète.
 *
 * Le parcours voulu est celui du bénévole qui choisit son mot de passe par le
 * lien de première connexion : un compte créé par l'administration n'a donc
 * aucune empreinte à sa naissance. La production gardait `passwordHash`
 * obligatoire pour la connexion historique ; cette migration retire cette
 * obligation sans toucher aux comptes existants, qui gardent leur empreinte et
 * continuent de fonctionner à l'identique.
 *
 * L'ancienne contrainte de production exigeait aussi l'émetteur à côté du sujet
 * de l'identité managée. L'application ne remplit jamais cet émetteur : il n'y a
 * qu'un fournisseur, et la référence est la configuration elle-même. La
 * contrainte est donc remplacée par l'exigence utile : un compte doit avoir soit
 * une empreinte historique, soit une identité managée. L'unicité du sujet, que
 * l'ancienne contrainte portait par paire, est conservée par un index dédié.
 *
 * Aucune ligne n'est créée, modifiée ni supprimée ici.
 */
export class ManagedIdentityOptionalPassword1794000000000 implements MigrationInterface {
  name = 'ManagedIdentityOptionalPassword1794000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const columns: { column_name: string }[] = await queryRunner.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'users'`,
    );
    const present = new Set(columns.map((column) => column.column_name));

    if (present.has('passwordHash')) {
      await queryRunner.query('ALTER TABLE public.users ALTER COLUMN "passwordHash" DROP NOT NULL');
    }

    if (!present.has('neon_auth_id')) return;

    // Lignee de production seulement : la ou la colonne historique existe encore.
    // Sur la lignee de previsualisation elle a disparu, et des comptes de fixture
    // vivent sans aucune identite : y poser cette contrainte casserait les jeux de
    // donnees de recette sans rien apporter.
    if (present.has('passwordHash')) {
      await queryRunner.query(
        'ALTER TABLE public.users DROP CONSTRAINT IF EXISTS "CHK_users_managed_identity_pair"',
      );
      await queryRunner.query(
        'ALTER TABLE public.users DROP CONSTRAINT IF EXISTS "CHK_users_identity_present"',
      );
      await queryRunner.query(`ALTER TABLE public.users ADD CONSTRAINT "CHK_users_identity_present"
        CHECK ("passwordHash" IS NOT NULL OR (neon_auth_id IS NOT NULL AND length(btrim(neon_auth_id)) > 0))`);
    }

    await queryRunner.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS "UQ_users_neon_auth_id" ON public.users (neon_auth_id) WHERE neon_auth_id IS NOT NULL',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const columns: { column_name: string }[] = await queryRunner.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'users'`,
    );
    const present = new Set(columns.map((column) => column.column_name));
    if (!present.has('passwordHash')) return;
    const orphans: unknown[] = await queryRunner.query(
      'SELECT 1 FROM public.users WHERE "passwordHash" IS NULL LIMIT 1',
    );
    if (orphans.length) {
      throw new Error(
        'Des comptes sans empreinte de mot de passe existent : restaurer une sauvegarde plutôt que de revenir en arrière',
      );
    }
    await queryRunner.query('DROP INDEX IF EXISTS "UQ_users_neon_auth_id"');
    await queryRunner.query(
      'ALTER TABLE public.users DROP CONSTRAINT IF EXISTS "CHK_users_identity_present"',
    );
    await queryRunner.query('ALTER TABLE public.users ALTER COLUMN "passwordHash" SET NOT NULL');
  }
}
