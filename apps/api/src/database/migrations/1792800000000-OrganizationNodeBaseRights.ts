import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Droit de base des commissions et sous-commissions : voir les membres de son equipe.
 *
 * Decision d'Emmanuel du 27/12 : chaque commission et sous-commission demarre avec un
 * droit preconfigure, reglable ensuite dans la matrice. Une personne rattachee a un
 * noeud obtient ce droit sans role supplementaire, et le perd quand le rattachement
 * s'arrete.
 *
 * Le COPIL est exclu : ce n'est pas une commission de terrain, ses membres portent des
 * roles explicites, et une portee « son equipe » n'y designe aucune equipe.
 *
 * Rejouable : une regle deja presente sur le meme sujet et le meme module n'est jamais
 * ecrasee, donc une configuration faite en administration survit a un rejeu.
 */
const BASE_MODULE = 'VOLUNTEER_DIRECTORY';
const BASE_LEVEL = 'VIEW';
const BASE_SCOPE = 'OWN_TEAM';

export class OrganizationNodeBaseRights1792800000000 implements MigrationInterface {
  name = 'OrganizationNodeBaseRights1792800000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO access_rules (subject_kind, subject_key, module, level, scope)
       SELECT 'ORG_NODE', vt.code, $1::varchar, $2::varchar, $3::varchar
         FROM volunteer_teams vt
        WHERE vt.organization_kind IN ('COMMISSION', 'SUB_COMMISSION')
          AND vt."isActive" = true
       ON CONFLICT (subject_kind, subject_key, module) DO NOTHING`,
      [BASE_MODULE, BASE_LEVEL, BASE_SCOPE],
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Ne retire que la regle posee ici, et seulement si personne ne l'a modifiee.
    await queryRunner.query(
      `DELETE FROM access_rules r
        USING volunteer_teams vt
        WHERE r.subject_kind = 'ORG_NODE'
          AND r.subject_key = vt.code
          AND vt.organization_kind IN ('COMMISSION', 'SUB_COMMISSION')
          AND r.module = $1::varchar
          AND r.level = $2::varchar
          AND r.scope = $3::varchar`,
      [BASE_MODULE, BASE_LEVEL, BASE_SCOPE],
    );
  }
}
