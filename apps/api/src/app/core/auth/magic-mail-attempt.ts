import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { MailSurface } from './auth-mail';

/** Parcours qui a ouvert la tentative : lien reçu par courriel, ou fournisseur social. */
export type LoginPurpose = 'magic' | 'google';

/**
 * Preuve navigateur indépendante du lien envoyé par courriel.
 *
 * Le courriel ne contient que l'identifiant de la tentative. Le secret reste dans
 * un cookie HttpOnly du navigateur qui a fait la demande : ouvrir le lien depuis
 * un autre navigateur ne suffit pas. Neon, lui, vérifie toujours son propre lien.
 */
const COOKIE = '__Host-alegria.magic-attempt';
const ATTRS = 'Path=/; HttpOnly; Secure; SameSite=Lax';
const VALUE = /^[A-Za-z0-9_-]{43}$/;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

export const CLEAR_MAGIC_ATTEMPT = `${COOKIE}=; ${ATTRS}; Max-Age=0`;

export type MagicAttempt = { id: string; secret: string; cookie: string };

export function newMagicAttempt(): MagicAttempt {
  const id = randomBytes(32).toString('base64url');
  const secret = randomBytes(32).toString('base64url');
  return { id, secret, cookie: `${COOKIE}=${secret}; ${ATTRS}; Max-Age=300` };
}

export function browserProof(header: string | undefined): string | null {
  const values = (header ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${COOKIE}=`))
    .map((part) => part.slice(COOKIE.length + 1));
  return values.length === 1 && VALUE.test(values[0]) ? values[0] : null;
}

@Injectable()
export class MagicMailAttempt {
  constructor(private readonly db: DataSource) {}

  async remember(
    attempt: MagicAttempt,
    subject: string | null,
    surface: MailSurface,
    purpose: LoginPurpose = 'magic',
  ): Promise<void> {
    await this.db.query(
      `WITH expired AS (DELETE FROM auth_login_attempt WHERE expires_at <= CURRENT_TIMESTAMP)
        INSERT INTO auth_login_attempt (id_hash, browser_hash, subject, surface, purpose)
        VALUES ($1, $2, $3, $4, $5)`,
      [hash(attempt.id), hash(attempt.secret), subject, surface, purpose],
    );
  }

  /** Une seule instruction consomme la preuve correspondante ; un autre navigateur n'en brûle aucune. */
  async take(
    id: unknown,
    cookie: string | undefined,
    surface: MailSurface,
    purpose: LoginPurpose = 'magic',
  ): Promise<string | null> {
    const proof = browserProof(cookie);
    if (typeof id !== 'string' || !VALUE.test(id) || !proof) return null;
    const rows: { subject: string | null }[] = await this.db.query(
      `WITH consumed AS (
        DELETE FROM auth_login_attempt
        WHERE id_hash = $1 AND browser_hash = $2 AND surface = $3 AND purpose = $4
          AND expires_at > CURRENT_TIMESTAMP
        RETURNING subject)
      SELECT subject FROM consumed`,
      [hash(id), hash(proof), surface, purpose],
    );
    // Le sujet peut être vide (parcours social) : c'est la preuve navigateur qui compte ici.
    return rows.length === 1 ? (rows[0].subject ?? '') : null;
  }
}
