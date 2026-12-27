import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Ajoute le noeud d'organigramme comme sujet de regle de droits.
 *
 * Une regle peut desormais viser une commission ou une sous-commission
 * (`volunteer_teams.code`, prefixe ORG_) en plus d'un role et d'un type d'equipe.
 * Aucune regle existante n'est modifiee : la migration ne fait qu'elargir la
 * contrainte de sujet, et se rejoue sans effet de bord.
 */
export class OrganizationNodeAccessRules1792700000000 implements MigrationInterface {
  name = 'OrganizationNodeAccessRules1792700000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "access_rules" DROP CONSTRAINT IF EXISTS "CHK_access_rules_kind"`);
    await queryRunner.query(`ALTER TABLE "access_rules" ADD CONSTRAINT "CHK_access_rules_kind"
      CHECK ("subject_kind" IN ('ROLE', 'TEAM_TYPE', 'ORG_NODE'))`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Retirer le sujet effacerait des regles decidees : on refuse tant qu'il en existe.
    const orgRules = await queryRunner.query(
      `SELECT 1 FROM "access_rules" WHERE "subject_kind" = 'ORG_NODE' LIMIT 1`,
    );
    if (orgRules.length) {
      throw new Error(
        'Des regles visent des commissions; les retirer avant de revenir au schema precedent',
      );
    }
    await queryRunner.query(`ALTER TABLE "access_rules" DROP CONSTRAINT IF EXISTS "CHK_access_rules_kind"`);
    await queryRunner.query(`ALTER TABLE "access_rules" ADD CONSTRAINT "CHK_access_rules_kind"
      CHECK ("subject_kind" IN ('ROLE', 'TEAM_TYPE'))`);
  }
}
