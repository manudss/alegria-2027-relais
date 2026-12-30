import { describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { DbActivityService } from './db-activity.service';

const fakeDataSource = (
  query: (sql: string) => Promise<unknown>,
  runnerQuery: (sql: string) => Promise<unknown> = query,
) => {
  const querySpy = vi.fn(query);
  const runnerQuerySpy = vi.fn(runnerQuery);
  const createQueryRunnerSpy = vi.fn(() => ({ query: runnerQuerySpy }));
  const dataSource = { query: querySpy, createQueryRunner: createQueryRunnerSpy };
  return { dataSource, querySpy, runnerQuerySpy, createQueryRunnerSpy };
};

const serviceOn = (stub: ReturnType<typeof fakeDataSource>) => {
  const service = new DbActivityService(stub.dataSource as unknown as DataSource);
  service.onModuleInit();
  return service;
};

describe('DbActivityService', () => {
  it('ne lance aucune requete et signale l inactivite quand rien ne l a sollicitee', () => {
    const stub = fakeDataSource(async () => [{ '?column?': 1 }]);
    const service = serviceOn(stub);

    const status = service.snapshot();

    expect(status.database).toBe('idle');
    expect(status.healthy).toBe(true);
    expect(status.lastActivityAt).toBeNull();
    expect(stub.querySpy).not.toHaveBeenCalled();
    expect(stub.createQueryRunnerSpy).not.toHaveBeenCalled();
  });

  it('retient la derniere requete reussie du trafic reel', async () => {
    const stub = fakeDataSource(async () => [{ '?column?': 1 }]);
    const service = serviceOn(stub);

    await stub.dataSource.query('SELECT 1');

    const status = service.snapshot();
    expect(status.database).toBe('ok');
    expect(status.healthy).toBe(true);
    expect(status.lastSuccessAt).not.toBeNull();
    expect(status.lastActivityAgeSeconds).toBe(0);
  });

  it('retient la derniere requete passee par un query runner', async () => {
    const stub = fakeDataSource(
      async () => [],
      async () => [{ id: 1 }],
    );
    const service = serviceOn(stub);

    await stub.dataSource.createQueryRunner().query('SELECT 1 FROM participants');

    expect(service.snapshot().database).toBe('ok');
    expect(stub.runnerQuerySpy).toHaveBeenCalledTimes(1);
  });

  it('signale l echec de la derniere requete sans en relancer une', async () => {
    const failure = Object.assign(new Error('connection terminated'), { code: 'ECONNRESET' });
    const stub = fakeDataSource(async () => {
      throw failure;
    });
    const service = serviceOn(stub);

    await expect(stub.dataSource.query('SELECT 1')).rejects.toThrow('connection terminated');

    const status = service.snapshot();
    expect(status.database).toBe('error');
    expect(status.healthy).toBe(false);
    expect(status.lastErrorKind).toBe('connection');
    expect(status.lastErrorCode).toBe('ECONNRESET');
    expect(JSON.stringify(status)).not.toContain('connection terminated');
    expect(stub.querySpy).toHaveBeenCalledTimes(1);
  });

  it('repasse a ok des que le trafic reel suivant aboutit', async () => {
    let fail = true;
    const stub = fakeDataSource(async () => {
      if (fail) throw new Error('boom');
      return [];
    });
    const service = serviceOn(stub);

    await expect(stub.dataSource.query('SELECT 1')).rejects.toThrow('boom');
    fail = false;
    await stub.dataSource.query('SELECT 1');

    expect(service.snapshot().database).toBe('ok');
  });
});
