import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertAuthOrigin } from './auth-token.guard';
import { siblingMobileOrigin } from './neon-auth';

// Le harnais de publication de production exige que /api/auth/logout reponde 204
// pour https://intranet.alegria2027.fr ET https://m.alegria2027.fr, et 403 pour une
// origine inconnue. Ce contrat etait perdu : seule l'origine exacte passait, donc
// l'application mobile etait refusee. La regle reste une liste exacte de deux hotes.

const headers = (origin: string) => ({ headers: { origin, host: 'intranet.alegria2027.fr' } });

describe('origine de l application mobile', () => {
  beforeEach(() => {
    vi.stubEnv('NEON_AUTH_BASE_URL', 'https://ep-fixture.neonauth.c-1.eu-central-1.aws.neon.tech/neondb/auth');
    vi.stubEnv('NEON_AUTH_APP_ORIGIN', 'https://intranet.alegria2027.fr');
    delete process.env.NEON_AUTH_OVH_DEMO_SIGN_IN;
    delete process.env.NEON_AUTH_OVH_TEST_SIGNUP;
    delete process.env.NEON_AUTH_OVH_TEST_SIGNUP_EXPIRES_AT;
  });

  afterEach(() => vi.unstubAllEnvs());

  it('accepte les deux hotes exacts de la production', () => {
    expect(() => assertAuthOrigin(headers('https://intranet.alegria2027.fr'))).not.toThrow();
    expect(() => assertAuthOrigin(headers('https://m.alegria2027.fr'))).not.toThrow();
  });

  it('refuse tout le reste, sans joker ni sous-domaine arbitraire', () => {
    for (const origin of [
      'https://fixture.invalid',
      'https://m.alegria2027.fr.evil.invalid',
      'http://m.alegria2027.fr',
      'https://m.alegria2027.fr:8443',
      'https://autre.alegria2027.fr',
      'https://alegria2027.fr',
      'https://test-m.alegria2027.fr',
      'https://intranet.alegria2027.fr.evil.invalid',
    ]) {
      expect(() => assertAuthOrigin(headers(origin)), origin).toThrow('Origine');
    }
  });

  it('derive l hote mobile de l origine applicative, pour la production comme pour la recette', () => {
    expect(siblingMobileOrigin('https://intranet.alegria2027.fr')).toBe('https://m.alegria2027.fr');
    expect(siblingMobileOrigin('https://test-intranet.alegria2027.fr')).toBe('https://test-m.alegria2027.fr');
    for (const origin of ['https://m.alegria2027.fr', 'https://alegria2027.fr', 'http://intranet.alegria2027.fr',
      'https://intranet.alegria2027.fr:8443', 'pas une url']) {
      expect(siblingMobileOrigin(origin), origin).toBeNull();
    }
  });
});
