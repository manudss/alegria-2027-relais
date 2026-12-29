import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Archives des listes : chaque message accepté par une liste est conservé dans l'intranet, et
 * lisible par les membres de cette liste seulement.
 *
 * Mailman ne stocke aucun message : il délègue à un archiveur. Le nôtre pousse chaque message
 * accepté vers l'API, qui l'enregistre ici. Le fil est reconstruit avec l'identifiant de
 * message et la réponse à, sans dépendre d'un moteur de recherche externe.
 */
export class MailingListArchives1793300000000 implements MigrationInterface {
  name = 'MailingListArchives1793300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS public.mailing_list_archives (
        id serial PRIMARY KEY,
        list_id integer NOT NULL,
        message_id varchar(255) NOT NULL,
        thread_id varchar(255) NOT NULL,
        in_reply_to varchar(255),
        subject text NOT NULL,
        from_address varchar(320) NOT NULL,
        from_name varchar(200),
        sent_at timestamptz NOT NULL,
        body text NOT NULL,
        attachment_names text[] NOT NULL DEFAULT '{}',
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "FK_mailing_list_archives_list" FOREIGN KEY (list_id)
          REFERENCES public.mailing_lists(id) ON DELETE CASCADE
      )`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_mailing_list_archives_message"
        ON public.mailing_list_archives(list_id, message_id)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IX_mailing_list_archives_thread"
        ON public.mailing_list_archives(list_id, thread_id, sent_at)`,
    );
  }

  /** Une descente efface des propos de bénévoles : elle ne se fait pas sans le dire. */
  async down(queryRunner: QueryRunner): Promise<void> {
    const existing = (await queryRunner.query(
      'SELECT 1 FROM public.mailing_list_archives LIMIT 1',
    )) as unknown[];
    if (existing.length) {
      throw new Error('Des messages sont archives; les effacer avant de retirer la table');
    }
    await queryRunner.query('DROP TABLE IF EXISTS public.mailing_list_archives');
  }
}
