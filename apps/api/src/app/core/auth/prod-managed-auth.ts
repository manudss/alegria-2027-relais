import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';

/**
 * Profil d'identité managée de la production (Better Auth géré par Neon).
 *
 * Le profil n'est attesté que si toutes les variables sont présentes et cohérentes
 * avec la cible exacte (branche, endpoint, base, rôles séparés, issuer, origine).
 * Sans attestation, aucune session managée n'est acceptée : la garde reste fermée
 * et l'authentification historique continue de fonctionner comme avant.
 *
 * Aucune valeur réelle n'est écrite ici : les valeurs de production sont fournies
 * par le déploiement, après lecture séparée de l'issuer.
 */

export type ManagedProfile = {
  branch: string;
  endpoint: string;
  database: string;
  runtimeRole: string;
  migrationRole: string;
  issuer: string;
  origin: string;
};

export type ManagedIdentity = { id: string; email: string; emailVerified?: boolean };

/** Origine exacte du profil : une requête d'un autre site ne peut pas ouvrir de session. */
export function assertManagedOrigin(origin: string | undefined, env: NodeJS.ProcessEnv = process.env): void {
  const profile = managedProfile(env);
  const alternate = (env.ALEGRIA_PROD_AUTH_CLIENT_ORIGINS ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  const exact = (value: string): boolean => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && url.origin === value && !url.port && dnsName.test(url.hostname);
    } catch { return false; }
  };
  if (!profile || !origin || alternate.length > 3 || !alternate.every(exact) ||
      (origin !== profile.origin && !alternate.includes(origin))) {
    throw new ForbiddenException('Origine non autorisée.');
  }
}

export const MANAGED_SESSION_COOKIE = '__Secure-neon-auth.session_token';

const identifier = /^[a-z][a-z0-9_]{0,62}$/;
const dnsName = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const neonSuffix = /^(?:\.c-[0-9]+)?\.[a-z0-9-]+\.[a-z0-9-]+\.neon\.tech$/;
const MOCK_HOST = '127.0.0.1';
const MOCK_PORT = '18729';

/**
 * Lit le profil dans l'environnement. Retourne null dès qu'une valeur manque,
 * diverge ou vient d'un autre environnement (préprod, aperçu, Render).
 */
export function managedProfile(env: NodeJS.ProcessEnv = process.env): ManagedProfile | null {
  const branch = env.ALEGRIA_PROD_AUTH_BRANCH ?? '';
  const endpoint = env.ALEGRIA_PROD_AUTH_ENDPOINT ?? '';
  const database = env.ALEGRIA_PROD_AUTH_DATABASE ?? '';
  const runtimeRole = env.ALEGRIA_PROD_AUTH_RUNTIME_ROLE ?? '';
  const migrationRole = env.ALEGRIA_PROD_AUTH_MIGRATION_ROLE ?? '';
  const origin = env.ALEGRIA_PROD_AUTH_ORIGIN ?? '';
  const issuer = env.ALEGRIA_PROD_AUTH_ISSUER ?? '';

  if (!/^br-[a-z0-9-]{1,60}$/.test(branch) || !/^ep-[a-z0-9-]{1,60}$/.test(endpoint) ||
      ![database, runtimeRole, migrationRole].every((value) => identifier.test(value)) ||
      ['postgres', 'template0', 'template1'].includes(database) ||
      [runtimeRole, migrationRole].some((role) => role === 'postgres' || role === 'neondb_owner' || /^(neon_|pg_)/.test(role)) ||
      runtimeRole === migrationRole ||
      env.ALEGRIA_PRODUCTION_STRICT_DB !== 'true' ||
      env.PREVIEW_DEPLOYMENT === 'true' || env.NEON_AUTH_DURABLE_CANARY !== undefined ||
      env.NEON_AUTH_SEED_TARGET !== undefined || env.NEON_DATABASE_URL !== undefined) {
    return null;
  }

  try {
    const app = new URL(origin);
    const mock = env.NODE_ENV === 'test';
    const appOriginOk = app.origin === origin && !app.search && !app.hash && !app.username && !app.password &&
      (app.protocol === 'https:' ? !app.port && dnsName.test(app.hostname)
        : mock && app.protocol === 'http:' && app.hostname === MOCK_HOST && app.port === MOCK_PORT);
    if (!appOriginOk) return null;

    const base = new URL(issuer);
    const prefix = `${endpoint}.neonauth`;
    const suffix = base.hostname.startsWith(prefix) ? base.hostname.slice(prefix.length) : '';
    const neonHost = base.protocol === 'https:' && neonSuffix.test(suffix);
    const mockHost = mock && base.protocol === 'http:' && base.hostname === MOCK_HOST && base.port === MOCK_PORT;
    const path = `/${database}/auth`;
    if (!(neonHost || mockHost) || base.href !== issuer || base.username || base.password || base.search || base.hash ||
        (neonHost && !!base.port) || ![path, `${path}/`].includes(base.pathname)) {
      return null;
    }

    const dsn = new URL(env.DATABASE_URL ?? '');
    // Production uses the same direct endpoint as the deploy-time identity check.
    const dsnHost = mockHost ? dsn.hostname.startsWith(`${endpoint}.`) : dsn.hostname === `${endpoint}${suffix}`;
    const dsnOk = dsn.protocol === 'postgresql:' &&
      dsnHost && dsn.username === runtimeRole && !!dsn.password &&
      (!dsn.port || dsn.port === '5432') && dsn.pathname === `/${database}` &&
      dsn.search === '?sslmode=verify-full' && !dsn.hash;
    if (!dsnOk) return null;

    return {
      branch, endpoint, database, runtimeRole, migrationRole,
      issuer: issuer.replace(/\/$/, ''), origin,
    };
  } catch {
    return null;
  }
}

/** Un seul cookie de session fournisseur est accepté, jamais un cookie applicatif. */
export function managedSessionCookie(header: string | undefined): string {
  const values = (header ?? '').split(';').map((piece) => piece.trim())
    .filter((piece) => piece.startsWith(`${MANAGED_SESSION_COOKIE}=`));
  return values.length === 1 && /^[\x21-\x7e]+$/.test(values[0]) ? values[0] : '';
}

/**
 * Résout la session auprès du fournisseur, avec le cookie du navigateur.
 * Le fournisseur reste seul juge de la validité : aucune signature n'est
 * interprétée localement, et une réponse incohérente est refusée.
 */
export async function managedSessionIdentity(profile: ManagedProfile, cookie: string): Promise<ManagedIdentity | null> {
  if (!cookie) return null;
  let response: Response;
  try {
    response = await fetch(`${profile.issuer}/get-session?disableCookieCache=true`, {
      method: 'GET',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
      headers: { origin: profile.origin, accept: 'application/json', cookie },
    });
  } catch {
    throw new ServiceUnavailableException('Le service de connexion est indisponible.');
  }
  if ([401, 403].includes(response.status)) return null;
  if (!response.ok) throw new ServiceUnavailableException('Session managée indisponible.');
  const data: { user?: ManagedIdentity; session?: { userId?: string } } | null =
    await response.json().catch(() => null);
  const user = data?.user;
  return typeof user?.id === 'string' && user.id.length > 0 && user.id.length <= 128 &&
    typeof user.email === 'string' && data?.session?.userId === user.id ? user : null;
}

export type ManagedDatabaseObservation = {
  database: string;
  loginRole: string;
  branch: string;
  endpoint: string;
  tls: boolean;
};

/** L'environnement ne suffit pas : la base jointe doit être la cible attestée. */
export function assertManagedTarget(profile: ManagedProfile, observed: ManagedDatabaseObservation): void {
  if (observed.database !== profile.database || observed.loginRole !== profile.runtimeRole ||
      observed.branch !== profile.branch || observed.endpoint !== profile.endpoint || observed.tls !== true) {
    throw new ServiceUnavailableException("Cible d'identité managée non attestée.");
  }
}

export const MANAGED_OBSERVATION_SQL = `SELECT current_database() AS database, current_user AS "loginRole",
  current_setting('neon.branch_id', true) AS branch, current_setting('neon.endpoint_id', true) AS endpoint`;

type DatabaseWire = { connection?: { stream?: { encrypted?: boolean; authorized?: boolean } } };

type ManagedQueryRunner = {
  connect(): Promise<DatabaseWire>;
  query(sql: string): Promise<Omit<ManagedDatabaseObservation, 'tls'>[]>;
  release(): Promise<void>;
};

/** Neon terminates client TLS in its proxy; pg_stat_ssl describes the downstream hop. */
export async function readManagedDatabaseObservation(
  runner: ManagedQueryRunner,
  sql: string,
): Promise<ManagedDatabaseObservation[]> {
  try {
    const client = await runner.connect();
    const peer = client?.connection?.stream;
    if (peer?.encrypted !== true || peer.authorized !== true) {
      throw new ServiceUnavailableException("Cible d'identité managée non attestée.");
    }
    return (await runner.query(sql)).map((row) => ({ ...row, tls: true }));
  } finally {
    await runner.release();
  }
}

export async function attestManagedDatabase(
  profile: ManagedProfile,
  query: (sql: string) => Promise<ManagedDatabaseObservation[]>,
): Promise<void> {
  const [observed] = await query(MANAGED_OBSERVATION_SQL);
  if (!observed) throw new ServiceUnavailableException("Cible d'identité managée non attestée.");
  assertManagedTarget(profile, observed);
}
