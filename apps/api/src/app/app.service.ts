import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

@Injectable()
export class AppService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  getData(): { message: string } {
    return { message: 'Hello API' };
  }

  /**
   * Ce que l instance sait d elle-meme : la version deployee, la date de
   * construction de l image, la date de mise en service et le slot qui la sert.
   *
   * Rien n est code en dur : tout vient de l environnement. La version et la
   * date de construction sont posees au moment de construire l image, le slot
   * et la date de mise en service au demarrage du conteneur. Une valeur absente
   * est rendue a null plutot que devinee.
   */
  getVersion(): {
    sha: string | null;
    builtAt: string | null;
    deployedAt: string | null;
    slot: string | null;
    environment: string;
  } {
    const read = (name: string): string | null => {
      const value = (process.env[name] ?? '').trim();
      return value.length > 0 ? value : null;
    };
    return {
      sha: read('ALEGRIA_RELEASE_SHA'),
      builtAt: read('ALEGRIA_RELEASE_BUILT_AT'),
      deployedAt: read('ALEGRIA_DEPLOYED_AT'),
      slot: read('ALEGRIA_SLOT'),
      environment: process.env.NODE_ENV ?? 'development',
    };
  }

  async getHealth(): Promise<{ status: 'ok'; environment: string; database: 'up' }> {
    try {
      await this.dataSource.query('SELECT 1');
    } catch (error) {
      throw new ServiceUnavailableException('Database connection is unavailable.');
    }

    return {
      status: 'ok',
      environment: process.env.NODE_ENV ?? 'development',
      database: 'up',
    };
  }
}
