import { ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuthController } from './auth.controller';
import { AuthTokenGuard } from './auth-token.guard';
import { AuthService } from './auth.service';
import { browserCookies, NeonAuth } from './neon-auth';
import { MANAGED_SESSION_COOKIE } from './prod-managed-auth';

// Fixtures uniquement : aucun identifiant, aucune empreinte, aucun issuer réels.
const profileEnv = (): Record<string, string> => ({
  ALEGRIA_PROD_AUTH_BRANCH: 'br-fiction-prod',
  ALEGRIA_PROD_AUTH_ENDPOINT: 'ep-fiction-prod',
  ALEGRIA_PROD_AUTH_DATABASE: 'allegria_prod_fiction',
  ALEGRIA_PROD_AUTH_RUNTIME_ROLE: 'fiction_runtime',
  ALEGRIA_PROD_AUTH_MIGRATION_ROLE: 'fiction_migrator',
  ALEGRIA_PROD_AUTH_ORIGIN: 'http://127.0.0.1:18729',
  ALEGRIA_PROD_AUTH_ISSUER: 'http://127.0.0.1:18729/allegria_prod_fiction/auth',
  ALEGRIA_PRODUCTION_STRICT_DB: 'true',
  DATABASE_URL: 'postgresql://fiction_runtime:placeholder@ep-fiction-prod.eu-west-1.aws.neon.tech/allegria_prod_fiction?sslmode=verify-full',
});
const stub = () => { for (const [key, value] of Object.entries(profileEnv())) vi.stubEnv(key, value); };
const unstub = () => vi.unstubAllEnvs();

const request = (overrides: { origin?: string; cookie?: string } = {}) => ({
  headers: { origin: 'http://127.0.0.1:18729', ...overrides } as Record<string, string>,
});
const response = () => {
  const headers: Record<string, string | string[]> = {};
  return { headers, setHeader: (name: string, value: string | string[]) => { headers[name.toLowerCase()] = value; } };
};

describe('Cookies de session : cloisonnement repris du client éprouvé', () => {
  it('ne réémet que les cookies du fournisseur, host-only et stricts, sans cache de session', () => {
    const headers = new Headers();
    headers.append('set-cookie', `${MANAGED_SESSION_COOKIE}=fiction-value; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=3600`);
    headers.append('set-cookie', '__Secure-neon-auth.session_data=fixture-cache; Path=/; HttpOnly; Secure');
    headers.append('set-cookie', '__Secure-neon-auth.dont_remember=1; Path=/; HttpOnly; Secure; Expires=Wed, 21 Oct 2026 07:28:00 GMT');
    headers.append('set-cookie', 'theme=dark; Path=/');
    const cookies = browserCookies(headers);
    expect(cookies).toHaveLength(2);
    expect(cookies[0]).toBe(`${MANAGED_SESSION_COOKIE}=fiction-value; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=3600`);
    expect(cookies[1]).toMatch(/^__Secure-neon-auth\.dont_remember=1; Path=\/; HttpOnly; Secure; SameSite=Strict; Expires=/);
    expect(cookies.join(' ')).not.toContain('session_data');
    expect(cookies.join(' ')).not.toContain('theme=');
  });
});

describe('Client managé : connexion, session, déconnexion contre un fournisseur fictif', () => {
  let server: Server;
  const seen: { path: string; origin: string; cookie: string }[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      seen.push({ path: String(req.url), origin: String(req.headers.origin ?? ''), cookie: String(req.headers.cookie ?? '') });
      const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { 'content-type': 'application/json', ...headers });
        res.end(JSON.stringify(body));
      };
      if (req.url === '/allegria_prod_fiction/auth/sign-in/email') {
        return send(200, { user: { id: 'subject-fiction', email: 'fiction@example.invalid' } },
          { 'set-cookie': `${MANAGED_SESSION_COOKIE}=fiction-value; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=3600` });
      }
      if (req.url === '/allegria_prod_fiction/auth/sign-out') return send(200, {});
      if (req.url?.startsWith('/allegria_prod_fiction/auth/get-session')) {
        return send(200, { user: { id: 'subject-inconnu', email: 'fiction@example.invalid', emailVerified: true }, session: { userId: 'subject-inconnu' } });
      }
      return send(404, {});
    });
    await new Promise<void>((resolve) => server.listen(18729, '127.0.0.1', resolve));
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('signe la session avec l’origine exacte du profil et ne garde que le cookie fournisseur', async () => {
    stub();
    try {
      const session = await new NeonAuth().signIn('fiction@example.invalid', 'fixture-password');
      expect(session.user).toEqual({ id: 'subject-fiction', email: 'fiction@example.invalid' });
      expect(session.cookies).toHaveLength(1);
      expect(session.cookie).toBe(`${MANAGED_SESSION_COOKIE}=fiction-value`);
      expect(seen.every((entry) => entry.origin === 'http://127.0.0.1:18729')).toBe(true);
      await new NeonAuth().signOut(session.cookie);
      expect(seen.some((entry) => entry.path === '/allegria_prod_fiction/auth/sign-out' && entry.cookie === session.cookie)).toBe(true);
    } finally {
      unstub();
    }
  });

  it('refuse un compte authentifié mais absent de la table, et révoque sa session', async () => {
    stub();
    try {
      const signOut = vi.fn(async () => []);
      const neon = {
        signIn: vi.fn(async () => ({ user: { id: 'subject-inconnu', email: 'fiction@example.invalid' }, cookies: ['cookie'], cookie: `${MANAGED_SESSION_COOKIE}=fiction-value` })),
        signOut,
      };
      const users = {
        manager: { connection: { createQueryRunner: () => ({
          connect: async () => ({ connection: { stream: { encrypted: true, authorized: true } } }),
          query: async () => [{ database: 'allegria_prod_fiction', loginRole: 'fiction_runtime', branch: 'br-fiction-prod', endpoint: 'ep-fiction-prod' }],
          release: async () => undefined,
        }) } },
        query: async () => [],
      };
      const service = new AuthService(users as never, { find: async () => [] } as never, {} as never, neon as never);
      await expect(service.loginManaged('fiction@example.invalid', 'fixture-password')).rejects.toBeInstanceOf(UnauthorizedException);
      expect(signOut).toHaveBeenCalledWith(`${MANAGED_SESSION_COOKIE}=fiction-value`);
    } finally {
      unstub();
    }
  });

  it('reste fermé sans profil : ni connexion managée, ni déconnexion', async () => {
    await expect(new NeonAuth().signIn('fiction@example.invalid', 'fixture-password'))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    const service = new AuthService({} as never, {} as never, {} as never);
    await expect(service.loginManaged('fiction@example.invalid', 'fixture-password'))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});

describe('Contrôleur de connexion : mode historique intact, mode managé fermé sans configuration', () => {
  const service = (managed: { user?: unknown; cookies?: string[] }) => ({
    login: vi.fn(async () => ({ accessToken: 'historique', tokenType: 'Bearer', user: { id: 7 } })),
    loginManaged: vi.fn(async () => managed),
    logoutManaged: vi.fn(async () => [`${MANAGED_SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`]),
  });

  it('sans profil attesté, la connexion historique répond comme avant et ne pose aucun cookie', async () => {
    const fake = service({});
    const controller = new AuthController(fake as never);
    const res = response();
    await expect(controller.login({ email: 'Fiction@Example.invalid', password: 'x' }, request() as never, res as never))
      .resolves.toEqual({ accessToken: 'historique', tokenType: 'Bearer', user: { id: 7 } });
    expect(fake.loginManaged).not.toHaveBeenCalled();
    expect(res.headers['set-cookie']).toBeUndefined();
    await controller.logout(request({ cookie: `${MANAGED_SESSION_COOKIE}=fiction-value` }) as never, res as never);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('avec profil attesté, seule une session managée est rendue, en cookies stricts', async () => {
    stub();
    try {
      const fake = service({ user: { id: 42, email: 'fiction@example.invalid', roles: ['ADMIN'] }, cookies: [`${MANAGED_SESSION_COOKIE}=fiction-value; Path=/; HttpOnly; Secure; SameSite=Strict`] });
      const controller = new AuthController(fake as never);
      const res = response();
      await expect(controller.login({ email: ' Fiction@Example.invalid ', password: 'fixture-password' }, request() as never, res as never))
        .resolves.toEqual({ user: { id: 42, email: 'fiction@example.invalid', roles: ['ADMIN'] } });
      expect(fake.loginManaged).toHaveBeenCalledWith('fiction@example.invalid', 'fixture-password');
      expect(res.headers['set-cookie']).toEqual([`${MANAGED_SESSION_COOKIE}=fiction-value; Path=/; HttpOnly; Secure; SameSite=Strict`]);

      const logoutRes = response();
      await controller.logout(request({ cookie: `${MANAGED_SESSION_COOKIE}=fiction-value` }) as never, logoutRes as never);
      expect(fake.logoutManaged).toHaveBeenCalled();
      expect(logoutRes.headers['set-cookie']).toHaveLength(1);
    } finally {
      unstub();
    }
  });

  it('refuse une origine étrangère avant toute connexion managée', async () => {
    stub();
    try {
      const fake = service({ user: { id: 42 } });
      const controller = new AuthController(fake as never);
      await expect(controller.login({ email: 'fiction@example.invalid', password: 'x' },
        request({ origin: 'https://fiction.example.invalid' }) as never, response() as never))
        .rejects.toBeInstanceOf(ForbiddenException);
      expect(fake.loginManaged).not.toHaveBeenCalled();
    } finally {
      unstub();
    }
  });
});

describe('Ancien front face à une API avec profil : le jeton invalide l’emporte sur le cookie', () => {
  it('refuse une requête portant un Bearer inutilisable même avec un cookie de session valide', async () => {
    stub();
    try {
      const resolveManagedSession = vi.fn(async () => ({ id: 42, email: 'fiction@example.invalid', roles: ['ADMIN'] }));
      const guard = new AuthTokenGuard({ resolveToken: async () => null, resolveManagedSession } as never);
      const context = (headers: Record<string, string>) => ({ switchToHttp: () => ({ getRequest: () => ({ headers }) }) }) as never;
      // L'ancien front stocke « undefined » comme jeton quand la réponse ne contient plus accessToken.
      await expect(guard.canActivate(context({ authorization: 'Bearer undefined', cookie: `${MANAGED_SESSION_COOKIE}=fiction-value` })))
        .rejects.toThrow('Token invalide');
      expect(resolveManagedSession).not.toHaveBeenCalled();
    } finally {
      unstub();
    }
  });
});
