import { managedProfile } from './prod-managed-auth';

/** Écran d'où part la demande : l'intranet ou l'appli Jour J. */
export type MailSurface = 'web' | 'mobile';

/**
 * Valeur opaque d'un vérificateur ou d'un jeton fournisseur.
 * Elle n'est jamais interprétée ici : le fournisseur reste seul juge.
 */
const MAIL_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._~+%:/=-';

/** Contrôle caractère par caractère : aucune expression régulière sur une valeur venue du client. */
export function validMailValue(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return false;
  for (const character of value) if (!MAIL_CHARS.includes(character)) return false;
  return true;
}

export function mailSurface(value: unknown): MailSurface | null {
  return value === 'web' || value === 'mobile' ? value : null;
}

/**
 * Mode d'envoi des liens de connexion.
 *
 * - `off` (défaut) : aucune demande n'est transmise au fournisseur, aucun courriel ne part.
 * - `capture` : boîte de capture isolée, réservée à la recette.
 * - `send` : envoi réel, seulement sur une cible managée attestée et avec
 *   l'autorisation explicite `ALEGRIA_PROD_AUTH_MAIL_SEND_ALLOWED=true`.
 *
 * Le mode est fermé par défaut : un déploiement sans ces variables ne peut pas
 * envoyer de courriel, même si le fournisseur est configuré.
 */
export type AuthMailMode = 'off' | 'capture' | 'send';

export function authMailMode(env: NodeJS.ProcessEnv = process.env): AuthMailMode {
  const raw = (env.ALEGRIA_PROD_AUTH_MAIL_MODE ?? '').trim().toLowerCase();
  if (raw !== 'capture' && raw !== 'send') return 'off';
  // Sans profil d'identité attesté, aucun lien ne doit partir : la cible n'est pas prouvée.
  if (!managedProfile(env)) return 'off';
  if (raw === 'send' && env.ALEGRIA_PROD_AUTH_MAIL_SEND_ALLOWED !== 'true') return 'off';
  return raw;
}

export function authMailEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return authMailMode(env) !== 'off';
}

/** Origine applicative attestée, ou null : sert à construire les URL de retour. */
export function authMailOrigin(env: NodeJS.ProcessEnv = process.env): string | null {
  return managedProfile(env)?.origin ?? null;
}

/**
 * Origine de retour : celle du navigateur qui a fait la demande, déjà validée
 * contre le profil attesté. La preuve navigateur est host-only : le retour doit
 * donc se faire sur l'hôte d'origine, sinon le cookie n'accompagne pas la requête.
 */
export function callbackOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.origin !== value) return null;
    const mock = url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port === '18729';
    if (!mock && (url.protocol !== 'https:' || url.port || !/^[a-z0-9.-]+$/.test(url.hostname))) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function loginPage(surface: MailSurface): string {
  return surface === 'mobile' ? '/m/login' : '/login';
}

/** Cookie de contexte de réinitialisation : porté par le seul chemin de retour. */
export const RESET_COOKIE = '__Secure-alegria.reset';
export const RESET_COOKIE_PATH = '/api/auth/password-reset';
export const RESET_COOKIE_ATTRS = `Path=${RESET_COOKIE_PATH}; HttpOnly; Secure; SameSite=Strict`;
export const CLEAR_RESET_COOKIE = `${RESET_COOKIE}=; ${RESET_COOKIE_ATTRS}; Max-Age=0`;

/** Un seul cookie de réinitialisation accepté, jamais concaténé avec un autre. */
export function resetContext(cookie: string | undefined): string {
  const values = (cookie ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${RESET_COOKIE}=`))
    .map((part) => part.slice(RESET_COOKIE.length + 1));
  return values.length === 1 && validMailValue(values[0]) ? values[0] : '';
}
