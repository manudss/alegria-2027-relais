import {
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';

import { assertIdentityWritesEnabled, durableDemoSignInTarget, durableEndpointPair, isDurableAuthCanary, durableSignupEnabled, isDurableSignupAddress } from './ovh-durable-auth';

// Trace de l echange de verificateur : presence et longueur du verificateur, code
// de reponse du fournisseur. Jamais de jeton, jamais d adresse.
const trace = new Logger('NeonAuth');

const SESSION = '__Secure-neon-auth.session_token';
const COOKIE_NAME = /^__Secure-neon-auth\.(session_token|session_data|dont_remember)$/;
const MAIL_VALUE = /^[A-Za-z0-9._~+%:/=-]{1,2048}$/;
const PREVIEW_MAIL_ORIGIN = /^https:\/\/al-(?:na-[1-9][0-9]{0,23}|pr[1-9][0-9]{0,5}(?:-neon)?)-api(?:-[a-z0-9]+)?\.onrender\.com$/;
// La preprod de recette de l'installation : la seule origine persistante autorisee, et
// seulement en mode capture (voir authMailEnabled).
const PREPROD_MAIL_ORIGIN = /^https:\/\/test-intranet\.alegria2027\.fr$/;
// La production : les deux hotes servis par la meme application (intranet et Jour J).
const PROD_MAIL_ORIGIN = /^https:\/\/(?:intranet|m)\.alegria2027\.fr$/;

export function validMailValue(value: unknown): value is string {
  return typeof value === 'string' && MAIL_VALUE.test(value);
}

export function authMailEnabled(env: NodeJS.ProcessEnv = process.env) {
  const origin = env.NEON_AUTH_APP_ORIGIN ?? '';
  const capture = env.NEON_AUTH_EMAIL_LINKS_MODE === 'capture';
  // La preprod de recette accepte l'envoi en capture, meme quand le canari d'authentification
  // durable est actif : le service ne retient que les adresses en @test.alegria2027.fr, et le
  // courrier part vers la capture, jamais vers un destinataire reel. La production et les
  // autres origines persistantes gardent leur refus.
  if (PREPROD_MAIL_ORIGIN.test(origin)) return capture;
  // Production : envoi reel, jamais en capture, et seulement sur un geste explicite.
  // Deux conditions, pour qu'aucune variable oubliee n'ouvre l'envoi par surprise :
  // le mode doit dire « live » et le drapeau de production doit etre pose.
  if (PROD_MAIL_ORIGIN.test(origin)) {
    return env.NEON_AUTH_EMAIL_LINKS_MODE === 'live' && env.ALEGRIA_AUTH_MAIL_LIVE === 'true';
  }
  if (isDurableAuthCanary(env)) return false;
  // No implicit sending on the production or persistent preproduction paths.
  return env.PREVIEW_DEPLOYMENT === 'true' && capture && PREVIEW_MAIL_ORIGIN.test(origin);
}

/**
 * Production servie : envoi reel autorise, sur les hotes de production seulement.
 *
 * Le mode « capture » de la preprod ne retient que les adresses de recette ; la
 * production, elle, ecrit a de vrais benevoles. Ce predicat dit laquelle des deux
 * situations s'applique, pour que les demandes de courriel ne restent pas
 * bloquees par la restriction de recette.
 */
export function authMailLiveProduction(env: NodeJS.ProcessEnv = process.env) {
  const origin = env.NEON_AUTH_APP_ORIGIN ?? '';
  return PROD_MAIL_ORIGIN.test(origin)
    && env.NEON_AUTH_EMAIL_LINKS_MODE === 'live'
    && env.ALEGRIA_AUTH_MAIL_LIVE === 'true';
}

export function neonCookie(header: string | undefined): string {
  // Neither application cookies nor the provider's cached session_data are sent upstream.
  const values = (header ?? '').split(';').map((piece) => piece.trim())
    .filter((piece) => piece.startsWith(`${SESSION}=`));
  return values.length === 1 && /^[\x21-\x7e]+$/.test(values[0]) ? values[0] : '';
}

// Le depart d une connexion sociale pose chez le fournisseur deux cookies de defi
// de session (dont une variante avec une faute dans son propre nom). L echange du
// verificateur les reclame : sans eux il repond 400 SESSION_CHALLENGE_COOKIE_NOT_FOUND.
// Ils voyagent donc par le navigateur, sur notre hote et pour le seul chemin social.
const CHALLENGE_NAME = /^__Secure-neon-auth[.]session_chall(?:enge|ange)$/;

function challengePart(cookie: string) {
  return cookie.split('=')[0].trim();
}

export function challengeCookies(headers: Headers): string[] {
  return headers.getSetCookie().flatMap((raw) => {
    const cookie = raw.split(';')[0].trim();
    if (!CHALLENGE_NAME.test(challengePart(cookie))) return [];
    // Meme duree que le fournisseur, et un chemin qui couvre le depart et le retour.
    return [[cookie, 'Path=/api/auth/social', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Max-Age=600'].join('; ')];
  });
}

export function challengeFromHeader(header: string | undefined): string | undefined {
  const parts = (header ?? '').split(';').map((value) => value.trim())
    .filter((value) => value.length > 0 && CHALLENGE_NAME.test(challengePart(value)));
  return parts.length > 0 ? parts.join('; ') : undefined;
}

export function browserCookies(headers: Headers): string[] {
  return headers.getSetCookie().flatMap((raw) => {
    const [cookie, ...attrs] = raw.split(';').map((x) => x.trim());
    const name = cookie.split('=')[0];
    if (!COOKIE_NAME.test(name) || name.endsWith('.session_data')) return [];
    const lifetime = attrs.filter((attr) => /^(?:max-age|expires)=/i.test(attr));
    // Host-only, same-origin session shared by the intranet and /m/; the provider owns the value.
    return [[cookie, 'Path=/', 'HttpOnly', 'Secure', 'SameSite=Strict', ...lifetime].join('; ')];
  });
}

/**
 * L'application mobile Jour J sert le meme service depuis son propre hote :
 * `m.<domaine>` pour `intranet.<domaine>`, `test-m.<domaine>` pour
 * `test-intranet.<domaine>`. La regle reste une liste exacte : deux hotes, aucun
 * joker, aucun sous-domaine arbitraire. C'est le contrat que le harnais de
 * publication de production verifie deja sur les deux hotes.
 */
export function siblingMobileOrigin(origin: string): string | null {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash || url.pathname !== '/') {
    return null;
  }
  const [label, ...apex] = url.hostname.split('.');
  const mobile = label === 'intranet' ? 'm' : label === 'test-intranet' ? 'test-m' : null;
  if (mobile === null || apex.length === 0) return null;
  return `https://${mobile}.${apex.join('.')}`;
}

export function neonConfig(env: NodeJS.ProcessEnv = process.env) {
  if (isDurableAuthCanary(env) && !durableEndpointPair(env, false)) {
    throw new ServiceUnavailableException('Configuration de recette Neon invalide.');
  }
  const value = env.NEON_AUTH_BASE_URL;
  const origin = env.NEON_AUTH_APP_ORIGIN;
  if (!value || !origin) throw new ServiceUnavailableException('Connexion Neon non configurée.');
  const url = new URL(value);
  const app = new URL(origin);
  const mock = env.NODE_ENV === 'test' && url.origin === 'http://127.0.0.1:18729';
  if ((!mock && (url.protocol !== 'https:' || !/^ep-[a-z0-9-]+\.neonauth(?:\.c-[0-9]+)?\.[a-z0-9-]+\.[a-z0-9-]+\.neon\.tech$/.test(url.hostname) || !!url.port)) ||
    !/^\/[A-Za-z0-9_-]+\/auth\/?$/.test(url.pathname) || url.username || url.password || url.search || url.hash ||
    origin !== app.origin || (app.protocol !== 'https:' && (app.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(app.hostname)))) {
    throw new ServiceUnavailableException('Configuration de connexion Neon invalide.');
  }
  return { base: url.href.replace(/\/$/, ''), origin };
}

export type NeonIdentity = { id: string; email: string; emailVerified?: boolean };
interface SessionResponse { user?: NeonIdentity; session?: { userId?: string } }

function identity(data: { user?: NeonIdentity } | null): NeonIdentity | null {
  const user = data?.user;
  return typeof user?.id === 'string' && user.id.length > 0 && user.id.length <= 128 &&
    typeof user.email === 'string' ? user : null;
}

@Injectable()
export class NeonAuth {
  private async request(path: string, options: { body?: Record<string, unknown>; cookie?: string; proxy?: boolean } = {}) {
    const { base, origin } = neonConfig();
    try {
      return await fetch(`${base}/${path}`, {
        method: options.body ? 'POST' : 'GET',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(8_000),
        headers: {
          origin,
          accept: 'application/json',
          ...(options.body ? { 'content-type': 'application/json' } : {}),
          ...(options.cookie ? { cookie: options.cookie } : {}),
          ...(options.proxy ? { 'x-neon-auth-middleware': 'true' } : {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
      });
    } catch {
      throw new ServiceUnavailableException('Le service de connexion est indisponible.');
    }
  }

  /**
   * Demarre une connexion par fournisseur social et renvoie l'URL de redirection.
   * Le fournisseur gere le consentement ; l'application ne voit aucun secret.
   */
  async startSocial(provider: 'google', callbackURL: string, errorCallbackURL: string) {
    const response = await this.request('sign-in/social', {
      body: { provider, callbackURL, errorCallbackURL },
      proxy: true,
    });
    const data = await response.json().catch(() => null);
    const url = typeof data?.url === 'string' && /^https:\/\/[^\s]+$/.test(data.url) ? data.url : null;
    if (!response.ok || !url) throw new ServiceUnavailableException('Connexion par fournisseur indisponible.');
    // Le defi suit le navigateur : c est lui qui le rendra au retour, sur notre hote.
    return { url, challenge: challengeCookies(response.headers) };
  }

  /** Demande l'envoi du lien de validation de l'adresse e-mail. */
  async sendVerificationEmail(email: string, callbackURL: string): Promise<void> {
    const response = await this.request('send-verification-email', { body: { email, callbackURL }, proxy: true });
    if (!response.ok) throw new ServiceUnavailableException('Envoi du lien de validation indisponible.');
  }

  async signIn(email: string, password: string) {
    if (!durableDemoSignInTarget()) assertIdentityWritesEnabled();
    return this.passwordSession(email, password);
  }

  async beginTestSignup(email: string, password: string) {
    this.assertTestAddress(email);
    const { origin } = neonConfig();
    const response = await this.request('sign-up/email', { body: {
      email, password, name: 'Compte de recette', callbackURL: `${origin}/api/auth/test-account`,
    } });
    if (!response.ok) throw new UnauthorizedException('Inscription de recette non confirmée.');
    // Never send a signup-time session to the browser, even on provider misconfiguration.
    const cookie = neonCookie(response.headers.getSetCookie().map((x) => x.split(';')[0]).join('; '));
    if (cookie) {
      await this.signOut(cookie);
      throw new ServiceUnavailableException('La vérification du compte de recette est mal configurée.');
    }
  }

  async signInTestAccount(email: string, password: string) {
    this.assertTestAddress(email);
    const session = await this.passwordSession(email, password);
    const verified = await this.getSession(session.cookie).catch(() => null);
    if (!verified || verified.id !== session.user.id || verified.email !== email || verified.emailVerified !== true) {
      await this.signOut(session.cookie);
      throw new UnauthorizedException('Compte de recette non vérifié.');
    }
    return { user: verified, cookies: session.cookies, cookie: session.cookie };
  }

  private assertTestAddress(email: string) {
    if (!durableSignupEnabled() || !isDurableSignupAddress(email)) {
      throw new UnauthorizedException('Adresse de recette non autorisée.');
    }
  }

  private async passwordSession(email: string, password: string) {
    const response = await this.request('sign-in/email', { body: { email, password } });
    if ([400, 401, 403].includes(response.status)) throw new UnauthorizedException('Email ou mot de passe invalide');
    const data = await response.json().catch(() => null);
    const user = identity(data);
    const cookies = browserCookies(response.headers);
    const cookie = neonCookie(cookies.find((part) => part.startsWith(`${SESSION}=`))?.split(';')[0]);
    if (!response.ok || !user || !cookie) throw new ServiceUnavailableException('Connexion Neon indisponible.');
    return { user, cookies, cookie };
  }

  async requestPasswordReset(email: string, redirectTo: string) {
    assertIdentityWritesEnabled();
    const response = await this.request('request-password-reset', { body: { email, redirectTo }, proxy: true });
    if (!response.ok) throw new ServiceUnavailableException('Envoi du lien indisponible.');
  }

  async resetPassword(token: string, newPassword: string): Promise<boolean> {
    assertIdentityWritesEnabled();
    const response = await this.request('reset-password', { body: { token, newPassword }, proxy: true });
    if (response.status === 400 || response.status === 401 || response.status === 403) return false;
    if (!response.ok) throw new ServiceUnavailableException('Réinitialisation indisponible.');
    return true;
  }

  async requestMagicLink(email: string, callbackURL: string, errorCallbackURL: string) {
    assertIdentityWritesEnabled();
    const response = await this.request('sign-in/magic-link', { body: { email, callbackURL, errorCallbackURL }, proxy: true });
    if (!response.ok) throw new ServiceUnavailableException('Envoi du lien indisponible.');
  }

  async exchangeMagicLink(verifier: string) {
    // The provider's email-link verifier is distinct from the social OAuth challenge.
    // Callers must consume the server-side Alegria browser proof before this exchange.
    if (isDurableAuthCanary()) return null;
    if (!validMailValue(verifier) || !verifier.startsWith('ml-')) return null;
    const query = new URLSearchParams({ neon_auth_session_verifier: verifier, disableCookieCache: 'true' });
    const response = await this.request(`get-session?${query}`, { proxy: true });
    if ([400, 401, 403].includes(response.status)) return null;
    if (!response.ok) throw new ServiceUnavailableException('Connexion par lien indisponible.');
    const cookies = browserCookies(response.headers);
    const cookie = neonCookie(cookies.find((part) => part.startsWith(`${SESSION}=`))?.split(';')[0]);
    if (!cookie) return null;
    const user = await this.getSession(cookie).catch(() => null);
    if (!user) {
      await this.signOut(cookie).catch(() => undefined);
      return null;
    }
    return { user, cookies, cookie };
  }

  /**
   * Echange le verificateur renvoye par le fournisseur contre une session.
   *
   * Meme chemin que le lien de connexion, sans le prefixe propre a ce lien : le
   * retour d'un fournisseur social presente un verificateur different. L'appelant
   * doit avoir consomme la preuve navigateur Alegria avant cet echange.
   */
  async exchangeSessionVerifier(verifier: unknown, challenge?: string) {
    if (isDurableAuthCanary()) {
      trace.warn('Echange de verificateur saute : mode canari actif.');
      return null;
    }
    if (!validMailValue(verifier)) {
      trace.warn(`Verificateur de session absent ou invalide (type ${typeof verifier}, longueur ${typeof verifier === 'string' ? verifier.length : 0}).`);
      return null;
    }
    const query = new URLSearchParams({ neon_auth_session_verifier: verifier, disableCookieCache: 'true' });
    const response = await this.request(`get-session?${query}`, { proxy: true, cookie: challenge });
    if (!response.ok) {
      trace.warn(`Verificateur de session refuse par le fournisseur (reponse ${response.status}, longueur ${verifier.length}, defi ${challenge ? 'present' : 'absent'}).`);
      if ([400, 401, 403].includes(response.status)) return null;
      throw new ServiceUnavailableException('Connexion par fournisseur indisponible.');
    }
    const cookies = browserCookies(response.headers);
    const cookie = neonCookie(cookies.find((part) => part.startsWith(`${SESSION}=`))?.split(';')[0]);
    if (!cookie) {
      trace.warn(`Echange accepte mais sans cookie de session (reponse ${response.status}, ${cookies.length} cookie(s) de session, longueur ${verifier.length}).`);
      return null;
    }
    const user = await this.getSession(cookie).catch(() => null);
    if (!user) {
      trace.warn('Echange accepte mais session illisible.');
      await this.signOut(cookie).catch(() => undefined);
      return null;
    }
    return { user, cookies, cookie };
  }

  async getSession(cookie: string): Promise<NeonIdentity | null> {
    if (!cookie) return null;
    const response = await this.request('get-session?disableCookieCache=true', { cookie });
    if ([401, 403].includes(response.status)) return null;
    if (!response.ok) throw new ServiceUnavailableException('Session Neon indisponible.');
    const data: SessionResponse | null = await response.json().catch(() => null);
    const user = identity(data);
    return user && data?.session?.userId === user.id ? user : null;
  }

  private async teamOAuth(path: 'oauth2/continue' | 'oauth2/consent', body: Record<string, unknown>, cookie: string) {
    const res = await this.request(path, { body, cookie });
    const data = res.ok ? await res.json().catch(() => null) : null;
    if (data?.redirect !== true || typeof data.url !== 'string') throw new ServiceUnavailableException('Retour de connexion indisponible.');
    return data.url as string;
  }

  continueTeamOAuth(query: string, cookie: string) {
    return this.teamOAuth('oauth2/continue', { selected: true, oauth_query: query }, cookie);
  }

  consentTeamOAuth(query: string, cookie: string, accept: boolean) {
    return this.teamOAuth('oauth2/consent', { accept, oauth_query: query }, cookie);
  }

  async signOut(cookie: string): Promise<string[]> {
    if (cookie) {
      const response = await this.request('sign-out', { body: {}, cookie });
      if (!response.ok && response.status !== 401) {
        throw new ServiceUnavailableException('Déconnexion Neon indisponible.');
      }
    }
    return [`${SESSION}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`];
  }

  async administrator() {
    assertIdentityWritesEnabled();
    const email = process.env.NEON_AUTH_SERVICE_EMAIL;
    const password = process.env.NEON_AUTH_SERVICE_PASSWORD;
    if (!email || !password) throw new ServiceUnavailableException('Gestion des comptes Neon non configurée.');
    const { cookie } = await this.signIn(email, password).catch(() => {
      throw new ServiceUnavailableException('Gestion des comptes Neon indisponible.');
    });
    return {
      create: async (email: string, password: string): Promise<NeonIdentity> => {
        const response = await this.request('admin/create-user', { cookie, body: { email, name: email, password, role: 'user' } });
        const data = await response.json().catch(() => null);
        if (response.status === 409 || data?.code === 'USER_ALREADY_EXISTS' || data?.code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL') {
          throw new ConflictException('Un compte Better Auth existe déjà pour cet email.');
        }
        const user = identity(data);
        if (!response.ok || !user || user.email.toLowerCase() !== email) {
          throw new ServiceUnavailableException('Création du compte Neon indisponible.');
        }
        return user;
      },
      changePassword: async (id: string, password: string) => {
        const response = await this.request('admin/set-user-password', { cookie, body: { userId: id, newPassword: password } });
        if (!response.ok) throw new ServiceUnavailableException('Modification du mot de passe Neon indisponible.');
        await this.revokeSessions(cookie, id);
      },
      setActive: async (id: string, active: boolean) => {
        const response = await this.request(active ? 'admin/unban-user' : 'admin/ban-user', { cookie, body: { userId: id } });
        if (!response.ok) throw new ServiceUnavailableException('Modification du compte Neon indisponible.');
        if (!active) await this.revokeSessions(cookie, id);
      },
      /** Marque l'adresse validee : appele quand le lien recu par courriel vient d'etre consomme. */
      setEmailVerified: async (id: string) => {
        const response = await this.request('admin/update-user', { cookie, body: { userId: id, data: { emailVerified: true } } });
        if (!response.ok) throw new ServiceUnavailableException('Validation d’adresse indisponible.');
      },
      close: async () => { await this.signOut(cookie); },
    };
  }

  /** Marque l'adresse d'un compte comme validee, avec le compte de service. */
  async markEmailVerified(subject: string): Promise<void> {
    const admin = await this.administrator();
    try {
      await admin.setEmailVerified(subject);
    } finally {
      await admin.close().catch(() => undefined);
    }
  }

  private async revokeSessions(cookie: string, id: string) {
    const response = await this.request('admin/revoke-user-sessions', { cookie, body: { userId: id } });
    if (!response.ok) throw new ServiceUnavailableException('Révocation des sessions Neon indisponible.');
  }
}

/**
 * Emetteur de l'identite managee : la base d'authentification configuree. Il n'y a
 * qu'un fournisseur (Better Auth manage), donc un seul emetteur possible ; les outils
 * qui s'y connectent doivent presenter exactement celui-la.
 */
export function managedIssuer(env: NodeJS.ProcessEnv = process.env): string {
  return neonConfig(env).base;
}
