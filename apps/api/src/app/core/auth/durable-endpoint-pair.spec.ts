import { describe, expect, it } from 'vitest';
import { durableEndpointPair } from './ovh-durable-auth';

// Fixture de la cible durable de recette : aucune valeur reelle, tout est fictif.
function target(overrides: Record<string, string | undefined> = {}) {
  const env: Record<string, string | undefined> = {
    NEON_AUTH_DURABLE_CANARY: 'true',
    ALEGRIA_PREPROD_STRICT_DB: 'true',
    OVH_AUTH_TARGET_BRANCH: 'br-fixture-separated',
    OVH_AUTH_TARGET_ENDPOINT: 'ep-fixture',
    OVH_AUTH_TARGET_DATABASE: 'fixture_auth',
    OVH_AUTH_TARGET_RUNTIME_ROLE: 'fixture_runtime',
    OVH_AUTH_TARGET_MIGRATION_ROLE: 'fixture_migration',
    OVH_AUTH_TARGET_CAPTURE_DOMAIN: 'capture.example.invalid',
    OVH_AUTH_TARGET_ORIGIN: 'https://test-intranet.alegria2027.fr',
    NEON_AUTH_APP_ORIGIN: 'https://test-intranet.alegria2027.fr',
    NEON_AUTH_BASE_URL: 'https://ep-fixture.neonauth.eu-central-1.aws.neon.tech/fixture_auth/auth',
    DATABASE_URL: 'postgresql://fixture_runtime:fixture@ep-fixture-pooler.eu-central-1.aws.neon.tech/fixture_auth?sslmode=verify-full',
    ...overrides,
  };
  return env as NodeJS.ProcessEnv;
}

describe('cible durable de la preprod', () => {
  it('accepte la capture des courriels de connexion', () => {
    expect(durableEndpointPair(target(), false)).not.toBeNull();
    expect(durableEndpointPair(target({ NEON_AUTH_EMAIL_LINKS_MODE: 'capture' }), false)).not.toBeNull();
  });

  it('refuse tout autre mode de courriel et les autres sorties du contrat', () => {
    expect(durableEndpointPair(target({ NEON_AUTH_EMAIL_LINKS_MODE: 'send' }), false)).toBeNull();
    expect(durableEndpointPair(target({ NEON_AUTH_EMAIL_LINKS_MODE: '' }), false)).toBeNull();
    expect(durableEndpointPair(target({ NEON_AUTH_SERVICE_EMAIL: 'service@example.invalid' }), false)).toBeNull();
    expect(durableEndpointPair(target({ PREVIEW_DEPLOYMENT: 'true' }), false)).toBeNull();
    expect(durableEndpointPair(target({ NEON_AUTH_DURABLE_CANARY: 'false' }), false)).toBeNull();
  });
});
