import { describe, expect, it } from 'vitest';
import { AppService } from './app.service';

describe('AppService', () => {
  it('returns the welcome message', () => {
    expect(new AppService().getData()).toEqual({ message: 'Hello API' });
  });

  const KEYS = ['ALEGRIA_RELEASE_NUMBER', 'ALEGRIA_RELEASE_SHA', 'ALEGRIA_RELEASE_BUILT_AT', 'ALEGRIA_DEPLOYED_AT', 'ALEGRIA_SLOT',
    'ALEGRIA_ENVIRONMENT', 'NODE_ENV'];

  const withEnv = (values: Record<string, string | undefined>, run: () => void): void => {
    const saved = new Map(KEYS.map((key) => [key, process.env[key]]));
    try {
      for (const key of KEYS) {
        if (values[key] === undefined) delete process.env[key];
        else process.env[key] = values[key];
      }
      run();
    } finally {
      for (const [key, value] of saved) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  };

  it('renders the deployed version from the environment, never a default', () => {
    withEnv(
      {
        ALEGRIA_RELEASE_NUMBER: '312',
        ALEGRIA_RELEASE_SHA: '46c8ae5216274c8db262bc5a3a84d15e847965ce',
        ALEGRIA_RELEASE_BUILT_AT: '2026-12-30T16:20:00Z',
        ALEGRIA_DEPLOYED_AT: '2026-12-31T09:00:00Z',
        ALEGRIA_SLOT: 'b',
      },
      () => {
        const version = new AppService(undefined as never).getVersion();
        expect(version.number).toBe('312');
        expect(version.sha).toBe('46c8ae5216274c8db262bc5a3a84d15e847965ce');
        expect(version.builtAt).toBe('2026-12-30T16:20:00Z');
        expect(version.deployedAt).toBe('2026-12-31T09:00:00Z');
        expect(version.slot).toBe('b');
      },
    );
  });

  it('names the environment it was told, even when NODE_ENV says production', () => {
    withEnv(
      { ALEGRIA_ENVIRONMENT: 'preprod', NODE_ENV: 'production' },
      () => {
        const version = new AppService(undefined as never).getVersion();
        expect(version.environment).toBe('preprod');
      },
    );
  });

  it('falls back to NODE_ENV when no environment is named', () => {
    withEnv(
      { ALEGRIA_ENVIRONMENT: undefined, NODE_ENV: 'production' },
      () => {
        const version = new AppService(undefined as never).getVersion();
        expect(version.environment).toBe('production');
      },
    );
  });

  it('says null rather than inventing a value when the environment is empty', () => {
    withEnv(
      {
        ALEGRIA_RELEASE_NUMBER: undefined,
        ALEGRIA_RELEASE_SHA: undefined,
        ALEGRIA_RELEASE_BUILT_AT: undefined,
        ALEGRIA_DEPLOYED_AT: undefined,
        ALEGRIA_SLOT: undefined,
      },
      () => {
        const version = new AppService(undefined as never).getVersion();
        expect(version.number).toBeNull();
        expect(version.sha).toBeNull();
        expect(version.builtAt).toBeNull();
        expect(version.deployedAt).toBeNull();
        expect(version.slot).toBeNull();
      },
    );
  });
});
