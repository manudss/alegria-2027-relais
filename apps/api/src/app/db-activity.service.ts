import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

type ErrorKind = 'connection' | 'query' | 'unknown';

type DatabaseActivity = {
  at: Date;
  durationMs: number;
  ok: boolean;
  errorKind: ErrorKind | null;
  errorCode: string | null;
};

export type DatabaseStatus = {
  database: 'ok' | 'error' | 'idle';
  healthy: boolean;
  lastActivityAt: string | null;
  lastActivityAgeSeconds: number | null;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastErrorKind: ErrorKind | null;
  lastErrorCode: string | null;
  source: 'passive';
  note: string;
};

const ERROR_MESSAGE_LIMIT = 300;

// Le detail complet reste dans les journaux du serveur : cette route est
// publique, elle ne doit rien laisser filtrer de l'hote, de l'utilisateur ou du
// schema. On ne relaie donc qu'un code et une famille d'erreur.
const errorCode = (error: unknown): string | null => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code.length <= 12 ? code : null;
};

const errorKind = (code: string | null): ErrorKind => {
  if (code === null) return 'unknown';
  if (/^(08|57P0)/.test(code) || /^(ECONN|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH)/.test(code)) return 'connection';
  return 'query';
};

const describeError = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error);
  return message.length > ERROR_MESSAGE_LIMIT ? `${message.slice(0, ERROR_MESSAGE_LIMIT)}…` : message;
};

/**
 * Consigne l'issue des requetes que le trafic reel declenche deja, sans jamais
 * en lancer une seule : la base Neon dort tant que personne ne la sollicite, et
 * une verification active la reveillerait (compute facture, mise en veille
 * repoussee). Le monitoring externe lit donc le dernier resultat observe.
 */
@Injectable()
export class DbActivityService implements OnModuleInit {
  private readonly logger = new Logger(DbActivityService.name);
  private lastSuccess: DatabaseActivity | null = null;
  private lastError: DatabaseActivity | null = null;
  private instrumented = false;

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  onModuleInit(): void {
    this.instrument();
  }

  /**
   * Etat de la base tel que le dernier trafic l'a laisse. Cette methode ne fait
   * aucune requete : elle ne lit que la memoire du processus.
   */
  snapshot(now: Date = new Date()): DatabaseStatus {
    const latest = this.latestActivity();
    const database = latest === null ? 'idle' : latest.ok ? 'ok' : 'error';

    return {
      database,
      healthy: database !== 'error',
      lastActivityAt: latest?.at.toISOString() ?? null,
      lastActivityAgeSeconds: latest === null ? null : Math.round((now.getTime() - latest.at.getTime()) / 1000),
      lastSuccessAt: this.lastSuccess?.at.toISOString() ?? null,
      lastErrorAt: this.lastError?.at.toISOString() ?? null,
      lastErrorKind: this.lastError?.errorKind ?? null,
      lastErrorCode: this.lastError?.errorCode ?? null,
      source: 'passive',
      note:
        database === 'idle'
          ? 'Aucune requete observee depuis le demarrage : la base n a pas ete sollicitee.'
          : 'Resultat de la derniere requete du trafic reel ; cette route ne lance aucune requete.',
    };
  }

  private latestActivity(): DatabaseActivity | null {
    if (this.lastSuccess === null) return this.lastError;
    if (this.lastError === null) return this.lastSuccess;
    return this.lastError.at > this.lastSuccess.at ? this.lastError : this.lastSuccess;
  }

  private instrument(): void {
    if (this.instrumented) return;
    this.instrumented = true;

    const originalQuery = this.dataSource.query.bind(this.dataSource);
    this.dataSource.query = this.tracked(originalQuery) as unknown as typeof this.dataSource.query;

    const originalCreateQueryRunner = this.dataSource.createQueryRunner.bind(this.dataSource);
    this.dataSource.createQueryRunner = ((...args: Parameters<typeof originalCreateQueryRunner>) => {
      const queryRunner = originalCreateQueryRunner(...args);
      queryRunner.query = this.tracked(queryRunner.query.bind(queryRunner)) as unknown as typeof queryRunner.query;
      return queryRunner;
    }) as typeof this.dataSource.createQueryRunner;

    this.logger.log('Surveillance passive de la base installee (aucune requete ajoutee).');
  }

  private tracked(
    query: (...args: never[]) => Promise<unknown>,
  ): (...args: never[]) => Promise<unknown> {
    const wrapped = async (...args: unknown[]): Promise<unknown> => {
      const startedAt = Date.now();
      try {
        const result = await query(...(args as never[]));
        this.record({ ok: true, durationMs: Date.now() - startedAt, errorKind: null, errorCode: null });
        return result;
      } catch (error) {
        const code = errorCode(error);
        this.logger.warn(`Requete en echec : ${describeError(error)}`);
        this.record({ ok: false, durationMs: Date.now() - startedAt, errorKind: errorKind(code), errorCode: code });
        throw error;
      }
    };
    return wrapped as unknown as (...args: never[]) => Promise<unknown>;
  }

  private record(outcome: Omit<DatabaseActivity, 'at'>): void {
    const activity: DatabaseActivity = { ...outcome, at: new Date() };
    if (activity.ok) {
      this.lastSuccess = activity;
      return;
    }
    this.lastError = activity;
  }
}
