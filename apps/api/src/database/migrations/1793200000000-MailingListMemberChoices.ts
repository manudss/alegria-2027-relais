import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Désabonnements : un bénévole qui quitte une liste n'est plus destinataire de cette liste.
 *
 * Le choix est propre au couple (liste, bénévole) : quitter une commission ne retire de rien
 * d'autre. La synchronisation lit cette table et écarte le membre du roster Mailman ; la ligne
 * reste en base, donc un désabonnement se voit et se défait sans passer par Mailman.
 */
export class MailingListMemberChoices1793200000000 implements MigrationInterface {
  name = 'MailingListMemberChoices1793200000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS public.mailing_list_unsubscriptions (
        id serial PRIMARY KEY,
        list_id integer NOT NULL,
        volunteer_id integer NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "FK_mailing_list_unsubscriptions_list" FOREIGN KEY (list_id)
          REFERENCES public.mailing_lists(id) ON DELETE CASCADE,
        CONSTRAINT "FK_mailing_list_unsubscriptions_volunteer" FOREIGN KEY (volunteer_id)
          REFERENCES public.volunteers(id) ON DELETE CASCADE
      )`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_mailing_list_unsubscriptions"
        ON public.mailing_list_unsubscriptions(list_id, volunteer_id)`,
    );
  }

  /** Aucune descente ne fait revenir d'office un membre qui s'est désabonné. */
  async down(queryRunner: QueryRunner): Promise<void> {
    const existing = await queryRunner.query(
      'SELECT 1 FROM public.mailing_list_unsubscriptions LIMIT 1',
    );
    if (existing.length) {
      throw new Error(
        'Des désabonnements sont enregistrés; les traiter avant de retirer la table',
      );
    }
    await queryRunner.query('DROP TABLE IF EXISTS public.mailing_list_unsubscriptions');
  }
}
