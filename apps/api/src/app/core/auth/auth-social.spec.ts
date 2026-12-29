import { afterEach, describe, expect, it, vi } from 'vitest';
import { googleEnabled, googleLinkVerifiedEmail } from './auth-social';
import { emailVerificationEnabled } from './auth-verification';

const managedEnv = (): Record<string, string> => ({
  NEON_AUTH_BASE_URL: 'https://ep-fiction.neonauth.eu-west-1.aws.neon.tech/fiction/auth',
  NEON_AUTH_APP_ORIGIN: 'https://intranet.fixture.test',
});

afterEach(() => vi.unstubAllEnvs());

describe('Ouverture de la connexion Google', () => {
  it('reste fermee sans drapeau, meme avec une identite managee configuree', () => {
    for (const [key, value] of Object.entries(managedEnv())) vi.stubEnv(key, value);
    expect(googleEnabled()).toBe(false);
    expect(googleLinkVerifiedEmail()).toBe(false);
  });

  it('reste fermee avec le drapeau mais sans identite managee configuree', () => {
    vi.stubEnv('ALEGRIA_GOOGLE_ENABLED', 'true');
    expect(googleEnabled()).toBe(false);
    expect(googleLinkVerifiedEmail()).toBe(false);
  });

  it('s ouvre avec le drapeau et une identite managee configuree', () => {
    for (const [key, value] of Object.entries(managedEnv())) vi.stubEnv(key, value);
    vi.stubEnv('ALEGRIA_GOOGLE_ENABLED', 'true');
    expect(googleEnabled()).toBe(true);
  });

  it('ne rattache par adresse que sur decision explicite', () => {
    for (const [key, value] of Object.entries(managedEnv())) vi.stubEnv(key, value);
    vi.stubEnv('ALEGRIA_GOOGLE_ENABLED', 'true');
    vi.stubEnv('ALEGRIA_GOOGLE_LINK_EMAIL', 'false');
    expect(googleLinkVerifiedEmail()).toBe(false);
    vi.stubEnv('ALEGRIA_GOOGLE_LINK_EMAIL', 'true');
    expect(googleLinkVerifiedEmail()).toBe(true);
  });

  it('n ouvre pas le rattachement quand la connexion Google est fermee', () => {
    for (const [key, value] of Object.entries(managedEnv())) vi.stubEnv(key, value);
    vi.stubEnv('ALEGRIA_GOOGLE_LINK_EMAIL', 'true');
    expect(googleLinkVerifiedEmail()).toBe(false);
  });
});

describe('Validation de l adresse e-mail', () => {
  it('suit le mode d envoi : fermee quand aucun fournisseur n est ouvert', () => {
    for (const [key, value] of Object.entries(managedEnv())) vi.stubEnv(key, value);
    expect(emailVerificationEnabled()).toBe(false);
  });

  it('reste fermee hors capture, meme en previsualisation', () => {
    for (const [key, value] of Object.entries(managedEnv())) vi.stubEnv(key, value);
    vi.stubEnv('PREVIEW_DEPLOYMENT', 'true');
    expect(emailVerificationEnabled()).toBe(false);
  });

  it('s ouvre en capture sur l origine de preprod de recette', () => {
    vi.stubEnv('NEON_AUTH_APP_ORIGIN', 'https://test-intranet.alegria2027.fr');
    vi.stubEnv('NEON_AUTH_EMAIL_LINKS_MODE', 'capture');
    expect(emailVerificationEnabled()).toBe(true);
  });
});
