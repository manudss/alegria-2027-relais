import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Identité managée Better Auth en production : branchement additif.
 *
 * - Deux colonnes nullables seulement : aucun identifiant de compte, empreinte
 *   historique, rôle, fiche bénévole ni organisation n'est modifié.
 * - `passwordHash` reste obligatoire : la connexion historique continue de
 *   fonctionner tant que la bascule n'est pas décidée.
 * - L'appariement est strict : jamais par e-mail, uniquement par (issuer, subject),
 *   et les deux colonnes sont présentes ou absentes ensemble.
 * - Aucun rattachement, aucune invitation et aucun compte n'est créé ici.
 */
export class ProdManagedIdentity1792200000000 implements MigrationInterface {
  name = 'ProdManagedIdentity1792200000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE public.users
      ADD COLUMN neon_auth_id varchar(128),
      ADD COLUMN neon_auth_issuer text,
      ADD CONSTRAINT "CHK_users_managed_identity_pair" CHECK (
        (neon_auth_id IS NULL AND neon_auth_issuer IS NULL) OR
        (neon_auth_id IS NOT NULL AND neon_auth_issuer IS NOT NULL AND
          length(btrim(neon_auth_id)) > 0 AND length(btrim(neon_auth_issuer)) > 0)
      ),
      ADD CONSTRAINT "UQ_users_managed_identity" UNIQUE (neon_auth_issuer, neon_auth_id)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const bound = await queryRunner.query(
      'SELECT 1 FROM public.users WHERE neon_auth_id IS NOT NULL LIMIT 1',
    );
    if (bound.length) {
      throw new Error(
        'Des comptes sont rattachés à une identité managée; détacher les comptes avant de retirer le schéma',
      );
    }
    await queryRunner.query(`ALTER TABLE public.users
      DROP CONSTRAINT "UQ_users_managed_identity",
      DROP CONSTRAINT "CHK_users_managed_identity_pair",
      DROP COLUMN neon_auth_issuer,
      DROP COLUMN neon_auth_id`);
  }
}
