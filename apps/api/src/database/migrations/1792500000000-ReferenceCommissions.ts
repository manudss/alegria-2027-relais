import type { MigrationInterface, QueryRunner } from 'typeorm';
import { PROPOSED_VOLUNTEER_TEAM_TYPES } from '../volunteer-team-types.data';
import {
  REFERENCE_ORGANIZATION,
  type ReferenceOrganizationNode,
} from '../reference-commissions.data';

/**
 * Données de référence des commissions : types d'équipes et nœuds d'organigramme.
 *
 * Tout est idempotent et sans écrasement : une ligne existante portant le même code
 * n'est ni modifiée, ni renommée, ni supprimée. La migration peut donc être rejouée
 * sur une base déjà peuplée sans effet de bord.
 */
export class ReferenceCommissions1792500000000 implements MigrationInterface {
  name = 'ReferenceCommissions1792500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await this.insertTeamTypes(queryRunner);
    await this.insertOrganization(queryRunner);
  }

  /** Aucun retrait : une descente ne doit pas supprimer une donnée peut-être utilisée. */
  async down(): Promise<void> {
    return;
  }

  private async insertTeamTypes(queryRunner: QueryRunner): Promise<void> {
    for (const [index, [code, label, description]] of PROPOSED_VOLUNTEER_TEAM_TYPES.entries()) {
      // Casts explicites : sans eux, Postgres déduit deux types pour le même
      // paramètre (text dans la liste, varchar dans la comparaison) et refuse (42P08).
      await queryRunner.query(
        `INSERT INTO public.volunteer_team_types (code, label, description, "sortOrder")
         SELECT v.code, v.label, v.description, v."sortOrder"
           FROM (VALUES ($1::varchar, $2::varchar, $3::varchar, $4::int))
                AS v(code, label, description, "sortOrder")
          WHERE NOT EXISTS (SELECT 1 FROM public.volunteer_team_types t WHERE t.code = v.code)`,
        [code, label, description, (index + 1) * 10],
      );
    }
  }

  private async insertOrganization(queryRunner: QueryRunner): Promise<void> {
    for (const node of orderByDepth(REFERENCE_ORGANIZATION)) {
      // Une équipe déjà présente avec ce code n'est jamais convertie : la rapprocher
      // est une décision humaine, pas un effet de bord de migration.
      const [existing] = await queryRunner.query(
        `SELECT id, organization_kind FROM public.volunteer_teams WHERE code = $1::varchar`,
        [node.code],
      );
      if (existing) continue;

      let parentId: number | null = null;
      if (node.kind !== 'COPIL') {
        if (!node.parentCode) continue;
        const [parent] = await queryRunner.query(
          `SELECT id FROM public.volunteer_teams WHERE code = $1::varchar`,
          [node.parentCode],
        );
        if (!parent) continue;
        parentId = Number(parent.id);
      } else {
        // Un seul COPIL est autorisé : on ne remplace pas celui qui existe déjà.
        const [copil] = await queryRunner.query(
          `SELECT id FROM public.volunteer_teams WHERE organization_kind = 'COPIL' LIMIT 1`,
        );
        if (copil) continue;
      }

      await queryRunner.query(
        `INSERT INTO public.volunteer_teams (name, code, organization_kind, parent_team_id)
         SELECT v.name, v.code, v.kind, $4::int
           FROM (VALUES ($1::varchar, $2::varchar, $3::varchar)) AS v(name, code, kind)
          WHERE NOT EXISTS (SELECT 1 FROM public.volunteer_teams t WHERE t.code = v.code)`,
        [node.name, node.code, node.kind, parentId],
      );
    }
  }
}

const DEPTH: Record<ReferenceOrganizationNode['kind'], number> = {
  COPIL: 0,
  COMMISSION: 1,
  SUB_COMMISSION: 2,
  TEAM: 3,
};

/** Parents avant enfants : la contrainte de structure l'exige à l'insertion. */
function orderByDepth(nodes: readonly ReferenceOrganizationNode[]): ReferenceOrganizationNode[] {
  return [...nodes].sort((a, b) => DEPTH[a.kind] - DEPTH[b.kind]);
}
