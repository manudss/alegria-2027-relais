import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { authMailEnabled, authMailMode, mailSurface, resetContext, validMailValue } from './auth-mail';
import { browserProof, newMagicAttempt } from './magic-mail-attempt';

// Fixtures uniquement : aucune valeur réelle, aucun identifiant, aucun issuer de production.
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

const stubProfile = () => {
  for (const [key, value] of Object.entries(profileEnv())) vi.stubEnv(key, value);
};
const stubMail = (mode: string, allowed = 'true') => {
  stubProfile();
  vi.stubEnv('ALEGRIA_PROD_AUTH_MAIL_MODE', mode);
  vi.stubEnv('ALEGRIA_PROD_AUTH_MAIL_SEND_ALLOWED', allowed);
};

const request = (overrides: { origin?: string; cookie?: string; query?: Record<string, string> } = {}) => ({
  headers: { origin: 'http://127.0.0.1:18729', ...overrides } as Record<string, string>,
  query: overrides.query ?? {},
});

const response = () => {
  const headers: Record<string, string | string[]> = {};
  return {
    headers,
    setHeader: (name: string, value: string | string[]) => {
      headers[name.toLowerCase()] = value;
    },
    redirect: (status: number, url: string) => {
      headers['location'] = url;
      headers['status'] = String(status);
    },
  };
};

const service = (overrides: Partial<Record<keyof AuthService, unknown>> = {}) =>
  ({
    requestAuthMail: vi.fn().mockResolvedValue([]),
    resetPassword: vi.fn().mockResolvedValue(true),
    finishMagicLink: vi.fn().mockResolvedValue(null),
    loginManaged: vi.fn(),
    logoutManaged: vi.fn(),
    login: vi.fn(),
    ...overrides,
  }) as unknown as AuthService;

afterEach(() => vi.unstubAllEnvs());

describe('Mode d’envoi des liens de connexion', () => {
  it('reste fermé sans variable, même avec un profil attesté', () => {
    stubProfile();
    expect(authMailMode()).toBe('off');
    expect(authMailEnabled()).toBe(false);
  });

  it('reste fermé quand le profil n’est pas attesté', () => {
    vi.stubEnv('ALEGRIA_PROD_AUTH_MAIL_MODE', 'capture');
    expect(authMailMode()).toBe('off');
  });

  it('n’ouvre l’envoi réel qu’avec l’autorisation explicite', () => {
    stubMail('send', 'false');
    expect(authMailMode()).toBe('off');
    stubMail('send', 'true');
    expect(authMailMode()).toBe('send');
  });

  it('accepte la capture sur une cible attestée', () => {
    stubMail('capture');
    expect(authMailMode()).toBe('capture');
  });

  it('ignore une valeur inconnue', () => {
    stubMail('production');
    expect(authMailMode()).toBe('off');
  });
});

describe('Valeurs et cookies', () => {
  it('n’accepte que des valeurs opaques bornées', () => {
    expect(validMailValue('ml-abc_123.~')).toBe(true);
    expect(validMailValue('')).toBe(false);
    expect(validMailValue('jeton avec espace')).toBe(false);
    expect(validMailValue('a'.repeat(2049))).toBe(false);
    expect(validMailValue(undefined)).toBe(false);
  });

  it('ne reconnaît que les deux écrans servis', () => {
    expect(mailSurface('web')).toBe('web');
    expect(mailSurface('mobile')).toBe('mobile');
    expect(mailSurface('autre')).toBeNull();
  });

  it('ne retient qu’un seul cookie de réinitialisation, jamais concaténé', () => {
    expect(resetContext('__Secure-alegria.reset=jeton-1')).toBe('jeton-1');
    expect(resetContext('__Secure-alegria.reset=a; __Secure-alegria.reset=b')).toBe('');
    expect(resetContext('__Secure-alegria.reset=jeton avec espace')).toBe('');
    expect(resetContext(undefined)).toBe('');
  });

  it('émet une preuve navigateur courte et refuse une preuve absente ou multiple', () => {
    const attempt = newMagicAttempt();
    expect(attempt.cookie).toContain('__Host-alegria.magic-attempt=');
    expect(attempt.cookie).toContain('Max-Age=300');
    expect(attempt.cookie).toContain('HttpOnly');
    expect(browserProof(attempt.cookie)).toBe(attempt.secret);
    expect(browserProof(undefined)).toBeNull();
    expect(browserProof('__Host-alegria.magic-attempt=a; __Host-alegria.magic-attempt=b')).toBeNull();
  });
});

describe('Routes de connexion par courriel', () => {
  it('annonce les méthodes réellement ouvertes', () => {
    stubProfile();
    const off = new AuthController(service()).methods();
    expect(off.magicLink).toBe(false);
    expect(off.passwordReset).toBe(false);
    stubMail('capture');
    const on = new AuthController(service()).methods();
    expect(on.magicLink).toBe(true);
    expect(on.passwordReset).toBe(true);
  });

  it('répond 404 quand le mode est fermé : aucune route de courriel exposée', async () => {
    stubProfile();
    const controller = new AuthController(service());
    await expect(controller.requestMagicLink({ email: 'a@b.fr', surface: 'web' }, request() as never, response() as never))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuse une adresse invalide ou un écran inconnu', async () => {
    stubMail('capture');
    const controller = new AuthController(service());
    await expect(controller.requestMagicLink({ email: 'pas-une-adresse', surface: 'web' }, request() as never, response() as never))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.requestMagicLink({ email: 'a@b.fr', surface: 'autre' }, request() as never, response() as never))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuse une origine étrangère', async () => {
    stubMail('capture');
    const controller = new AuthController(service());
    await expect(controller.requestMagicLink(
      { email: 'a@b.fr', surface: 'web' },
      request({ origin: 'https://ailleurs.example' }) as never,
      response() as never,
    )).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('transmet l’adresse normalisée et pose la preuve navigateur', async () => {
    stubMail('capture');
    const auth = service({ requestAuthMail: vi.fn().mockResolvedValue(['__Host-alegria.magic-attempt=preuve; Path=/']) });
    const controller = new AuthController(auth);
    const res = response();
    await controller.requestMagicLink({ email: '  Ben@Exemple.FR ', surface: 'web' }, request() as never, res as never);
    expect(auth.requestAuthMail).toHaveBeenCalledWith('ben@exemple.fr', 'web', 'magic', 'http://127.0.0.1:18729');
    expect(res.headers['set-cookie']).toEqual(['__Host-alegria.magic-attempt=preuve; Path=/']);
  });

  it('place le jeton de réinitialisation dans un cookie et retire l’URL du jeton', () => {
    stubMail('capture');
    const controller = new AuthController(service());
    const res = response();
    controller.resetCallback('web', request({ query: { token: 'jeton-1' } }) as never, res as never);
    expect(String(res.headers['set-cookie'])).toContain('__Secure-alegria.reset=jeton-1');
    expect(res.headers['location']).toBe('/login?auth=reset');
  });

  it('renvoie l’écran vers une erreur claire quand le lien de réinitialisation est invalide', () => {
    stubMail('capture');
    const controller = new AuthController(service());
    const res = response();
    controller.resetCallback('mobile', request({ query: { error: 'invalid' } }) as never, res as never);
    expect(res.headers['location']).toBe('/m/login?auth=reset-error');
  });

  it('ne délivre aucune session quand la preuve navigateur manque', async () => {
    stubMail('capture');
    const controller = new AuthController(service());
    const res = response();
    await controller.magicCallback('web', request({ query: { neon_auth_session_verifier: 'ml-verifier' } }) as never, res as never);
    expect(res.headers['location']).toBe('/login?auth=magic-error');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('pose la session et efface la preuve quand le lien est accepté', async () => {
    stubMail('capture');
    const auth = service({ finishMagicLink: vi.fn().mockResolvedValue(['__Secure-neon-auth.session_token=session; Path=/']) });
    const controller = new AuthController(auth);
    const res = response();
    await controller.magicCallback('mobile', request({ query: { neon_auth_session_verifier: 'ml-verifier', attempt: 'a'.repeat(43) } }) as never, res as never);
    expect(res.headers['location']).toBe('/m/');
    const cookies = res.headers['set-cookie'] as string[];
    expect(cookies[0]).toContain('Max-Age=0');
    expect(cookies[1]).toContain('__Secure-neon-auth.session_token=session');
  });

  it('refuse un nouveau mot de passe trop court sans appeler le fournisseur', async () => {
    stubMail('capture');
    const auth = service();
    const controller = new AuthController(auth);
    await expect(controller.completePasswordReset(
      { newPassword: 'court' },
      request({ cookie: '__Secure-alegria.reset=jeton-1' }) as never,
      response() as never,
    )).rejects.toBeInstanceOf(BadRequestException);
    expect(auth.resetPassword).not.toHaveBeenCalled();
  });

  it('refuse la réinitialisation sans cookie de contexte', async () => {
    stubMail('capture');
    const auth = service();
    const controller = new AuthController(auth);
    await expect(controller.completePasswordReset(
      { newPassword: 'motdepasse-solide-2027' },
      request() as never,
      response() as never,
    )).rejects.toBeInstanceOf(BadRequestException);
    expect(auth.resetPassword).not.toHaveBeenCalled();
  });
});
