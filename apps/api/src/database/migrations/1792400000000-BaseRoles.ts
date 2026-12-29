import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Référentiel des rôles de base.
 *
 * La production a été installée sans les données de démonstration : seuls deux
 * rôles existaient, et l'attribution du rôle Animateur à la création d'un compte
 * ne trouvait aucune ligne à insérer, sans lever d'erreur. Cette migration ajoute
 * les rôles que l'application utilise. Elle est idempotente : elle n'écrase aucun
 * rôle existant, n'en renomme et n'en supprime aucun.
 */
const BASE_ROLES: { code: string; label: string }[] = [
  { code: 'ADMIN', label: 'Administrateur' },
  { code: 'SCANNER', label: 'Scanner (contrôle d’accès)' },
  { code: 'BADGE_MANAGER', label: 'Gestion des badges' },
  { code: 'COORDINATOR', label: 'Coordinateur' },
  { code: 'HEALTH', label: 'Équipe santé' },
  { code: 'CATERING', label: 'Restauration : besoins agrégés' },
  { code: 'ANIMATOR', label: 'Animateur' },
  { code: 'LOGISTICS', label: 'Logistique' },
  { code: 'VOLUNTEERS', label: 'Bénévoles' },
  { code: 'VIEWER', label: 'Lecture seule' },
];

export class BaseRoles1792400000000 implements MigrationInterface {
  name = 'BaseRoles1792400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const role of BASE_ROLES) {
      // Casts explicites : sans eux, Postgres déduit deux types différents pour le
      // même paramètre (text dans la liste, varchar dans la comparaison) et refuse
      // la requête au démarrage (42P08).
      await queryRunner.query(
        `INSERT INTO public.roles (code, label)
         SELECT v.code, v.label
           FROM (VALUES ($1::varchar, $2::varchar)) AS v(code, label)
          WHERE NOT EXISTS (SELECT 1 FROM public.roles r WHERE r.code = v.code)`,
        [role.code, role.label],
      );
    }
  }

  /** Aucun retrait : une descente ne doit pas supprimer un rôle peut-être utilisé. */
  async down(): Promise<void> {
    return;
  }
}
