import type { MigrationInterface, QueryRunner } from 'typeorm';
import { REFERENCE_MAILING_LISTS } from '../mailing-lists-reference.data';

/**
 * Deux listes par nœud classé : une liste d'équipe sur l'alias court, une liste de diffusion
 * sur `alegria-tous-…`.
 *
 * Décision d'Emmanuel (28 déc. 2026, 20h58) : chaque commission et sous-commission doit avoir
 * une liste de discussion entre ses membres, et une liste de diffusion que seuls les
 * responsables alimentent et qui arrose tout ce qui est rattaché en dessous.
 *
 * Sur une base qui portait l'ancien référentiel (une seule liste de diffusion par nœud), les
 * lignes existantes deviennent les listes d'équipe **seulement si personne ne les a
 * reconfigurées**, et les listes de diffusion manquantes sont ajoutées sous `tous-`. Aucune
 * ligne n'est supprimée : un noyau Mailman déjà synchronisé garde ses listes, et la
 * synchronisation suivante ajuste les membres.
 */
export class MailingListsTwoPerNode1793000000000 implements MigrationInterface {
  name = 'MailingListsTwoPerNode1793000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // 1. L'ancienne liste unique d'un noeud devient sa liste d'equipe, si elle est intacte.
    for (const list of REFERENCE_MAILING_LISTS.filter((entry) => entry.role === 'team')) {
      const previous =
        list.kind === 'COPIL'
          ? { policy: 'copil-broadcast', audience: 'all-volunteers' }
          : { policy: 'moderated-broadcast', audience: 'team-and-descendants' };
      await queryRunner.query(
        `UPDATE public.mailing_lists
            SET policy = $2::varchar, audience = $3::varchar, updated_at = now()
          WHERE local_part = $1::varchar
            AND policy = $4::varchar
            AND audience = $5::varchar`,
        [list.localPart, list.policy, list.audience, previous.policy, previous.audience],
      );
    }

    // 2. Les listes du referentiel qui manquent encore, sans doublon et sans ecraser un reglage.
    for (const list of REFERENCE_MAILING_LISTS) {
      await queryRunner.query(
        `INSERT INTO public.mailing_lists
           (team_id, local_part, policy, audience, manager_team_id,
            include_managers_in_audience, weekly_digest_enabled, enabled)
         SELECT t.id, $1::varchar, $2::varchar, $3::varchar, m.id, true, false, false
           FROM public.volunteer_teams t
           JOIN public.volunteer_teams m ON m.code = $4::varchar
          WHERE t.code = $5::varchar
            AND NOT EXISTS (SELECT 1 FROM public.mailing_lists l WHERE l.local_part = $1::varchar)`,
        [list.localPart, list.policy, list.audience, list.managerTeamCode, list.teamCode],
      );
    }

    // 3. Une liste ajoutee doit avoir sa ligne d'etat de synchronisation.
    await queryRunner.query(
      `INSERT INTO public.mailing_list_sync_state (list_id)
       SELECT l.id FROM public.mailing_lists l
       ON CONFLICT (list_id) DO NOTHING`,
    );
  }

  /**
   * Descente refusee des qu'une liste de diffusion a ete synchronisee : la retirer de la base
   * laisserait une liste vivante dans le noyau sans configuration pour la tenir.
   */
  async down(queryRunner: QueryRunner): Promise<void> {
    const synced = (await queryRunner.query(
      `SELECT 1 FROM public.mailing_lists l
         JOIN public.mailing_list_sync_state s ON s.list_id = l.id
        WHERE l.local_part LIKE 'alegria-tous-%'
          AND (s.requested > 0 OR s.last_synced_at IS NOT NULL)
        LIMIT 1`,
    )) as unknown[];
    if (synced.length) {
      throw new Error(
        'Des listes de diffusion ont été synchronisées; les retirer laisserait des listes sans configuration',
      );
    }
    await queryRunner.query(
      `DELETE FROM public.mailing_list_sync_state
        WHERE list_id IN (SELECT id FROM public.mailing_lists WHERE local_part LIKE 'alegria-tous-%')`,
    );
    await queryRunner.query(`DELETE FROM public.mailing_lists WHERE local_part LIKE 'alegria-tous-%'`);
    for (const list of REFERENCE_MAILING_LISTS.filter((entry) => entry.role === 'team')) {
      const restored =
        list.kind === 'COPIL'
          ? { policy: 'copil-broadcast', audience: 'all-volunteers' }
          : { policy: 'moderated-broadcast', audience: 'team-and-descendants' };
      await queryRunner.query(
        `UPDATE public.mailing_lists
            SET policy = $2::varchar, audience = $3::varchar, updated_at = now()
          WHERE local_part = $1::varchar
            AND policy = $4::varchar
            AND audience = $5::varchar`,
        [list.localPart, restored.policy, restored.audience, list.policy, list.audience],
      );
    }
  }
}
