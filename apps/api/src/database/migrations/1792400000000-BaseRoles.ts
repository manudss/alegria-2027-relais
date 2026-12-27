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
      await queryRunner.query(
        `INSERT INTO public.roles (code, label)
         SELECT $1, $2
          WHERE NOT EXISTS (SELECT 1 FROM public.roles WHERE code = $1)`,
        [role.code, role.label],
      );
    }
  }

  /** Aucun retrait : une descente ne doit pas supprimer un rôle peut-être utilisé. */
  async down(): Promise<void> {
    return;
  }
}
