import { describe, expect, it } from 'vitest';
import { authMailEnabled } from './neon-auth';

const PREPROD = 'https://test-intranet.alegria2027.fr';
const PREVIEW = 'https://al-na-1-api.onrender.com';

describe('envoi des courriels de connexion', () => {
  it('autorise la preprod de recette en capture, meme sous le canari durable', () => {
    expect(authMailEnabled({
      NEON_AUTH_APP_ORIGIN: PREPROD,
      NEON_AUTH_EMAIL_LINKS_MODE: 'capture',
      NEON_AUTH_DURABLE_CANARY: 'true',
    })).toBe(true);
  });

  it('refuse la preprod de recette hors capture', () => {
    expect(authMailEnabled({ NEON_AUTH_APP_ORIGIN: PREPROD })).toBe(false);
    expect(authMailEnabled({ NEON_AUTH_APP_ORIGIN: PREPROD, NEON_AUTH_EMAIL_LINKS_MODE: 'send' })).toBe(false);
  });

  it('refuse une origine de production, meme en capture', () => {
    expect(authMailEnabled({
      NEON_AUTH_APP_ORIGIN: 'https://alegria2027.fr',
      NEON_AUTH_EMAIL_LINKS_MODE: 'capture',
    })).toBe(false);
    expect(authMailEnabled({
      NEON_AUTH_APP_ORIGIN: 'https://alegria2027.fr',
      NEON_AUTH_EMAIL_LINKS_MODE: 'capture',
      PREVIEW_DEPLOYMENT: 'true',
    })).toBe(false);
  });

  it('garde le regime des previsualisations Render', () => {
    expect(authMailEnabled({
      NEON_AUTH_APP_ORIGIN: PREVIEW,
      NEON_AUTH_EMAIL_LINKS_MODE: 'capture',
      PREVIEW_DEPLOYMENT: 'true',
    })).toBe(true);
    expect(authMailEnabled({
      NEON_AUTH_APP_ORIGIN: PREVIEW,
      NEON_AUTH_EMAIL_LINKS_MODE: 'capture',
    })).toBe(false);
    expect(authMailEnabled({
      NEON_AUTH_APP_ORIGIN: PREVIEW,
      NEON_AUTH_EMAIL_LINKS_MODE: 'capture',
      PREVIEW_DEPLOYMENT: 'true',
      NEON_AUTH_DURABLE_CANARY: 'true',
    })).toBe(false);
  });

  it('ouvre la production seulement en envoi reel et sur un geste explicite', () => {
    const PROD = 'https://intranet.alegria2027.fr';
    expect(authMailEnabled({
      NEON_AUTH_APP_ORIGIN: PROD,
      NEON_AUTH_EMAIL_LINKS_MODE: 'live',
      ALEGRIA_AUTH_MAIL_LIVE: 'true',
    })).toBe(true);
    expect(authMailEnabled({
      NEON_AUTH_APP_ORIGIN: 'https://m.alegria2027.fr',
      NEON_AUTH_EMAIL_LINKS_MODE: 'live',
      ALEGRIA_AUTH_MAIL_LIVE: 'true',
    })).toBe(true);
    // Sans le drapeau, la production reste fermee.
    expect(authMailEnabled({ NEON_AUTH_APP_ORIGIN: PROD, NEON_AUTH_EMAIL_LINKS_MODE: 'live' })).toBe(false);
    // Le mode capture n'ouvre jamais la production.
    expect(authMailEnabled({
      NEON_AUTH_APP_ORIGIN: PROD,
      NEON_AUTH_EMAIL_LINKS_MODE: 'capture',
      ALEGRIA_AUTH_MAIL_LIVE: 'true',
    })).toBe(false);
    // Un sous-domaine non prevu reste refuse.
    expect(authMailEnabled({
      NEON_AUTH_APP_ORIGIN: 'https://test-intranet.alegria2027.fr.evil.example',
      NEON_AUTH_EMAIL_LINKS_MODE: 'live',
      ALEGRIA_AUTH_MAIL_LIVE: 'true',
    })).toBe(false);
  });
});
