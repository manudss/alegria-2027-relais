import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tentatives de connexion par lien (courriel, puis fournisseur social).
 *
 * Table additive, sans donnée métier : seul le condensat de l'identifiant et celui
 * de la preuve navigateur sont stockés, avec l'écran d'origine, le parcours et une
 * expiration courte. Aucune adresse e-mail, aucun jeton fournisseur n'est conservé ici.
 */
export class AuthMailAttempt1792300000000 implements MigrationInterface {
  name = 'AuthMailAttempt1792300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE public.auth_login_attempt (
      id_hash char(64) PRIMARY KEY,
      browser_hash char(64) NOT NULL,
      subject varchar(128),
      surface varchar(8) NOT NULL,
      purpose varchar(16) NOT NULL DEFAULT 'magic',
      expires_at timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '5 minutes'),
      created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "CHK_auth_login_attempt_surface" CHECK (surface IN ('web', 'mobile')),
      CONSTRAINT "CHK_auth_login_attempt_purpose" CHECK (purpose IN ('magic', 'google'))
    )`);
    await queryRunner.query(
      'CREATE INDEX "IDX_auth_login_attempt_expires" ON public.auth_login_attempt (expires_at)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE public.auth_login_attempt');
  }
}
