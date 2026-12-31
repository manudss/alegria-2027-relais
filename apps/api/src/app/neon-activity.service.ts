import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export type NeonSample = {
  at: string;
  state: 'active' | 'idle' | 'unknown';
  lastActiveAt: string | null;
  suspendedAt: string | null;
};

export type NeonPeriod = {
  from: string;
  to: string;
  state: 'active' | 'idle' | 'unknown';
};

export type NeonActivitySummary = {
  enabled: boolean;
  file: string;
  samples: number;
  windowHours: number;
  current: NeonSample | null;
  activeSeconds: number;
  idleSeconds: number;
  periods: NeonPeriod[];
  lastError: string | null;
};

const DEFAULT_FILE = '/var/lib/alegria/neon-activity.jsonl';
const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Suit l'etat du compute Neon sans jamais l'interroger en SQL : on lit l'etat de
 * l'endpoint sur le plan de controle (API de gestion Neon), qui ne reveille pas
 * le compute, et on garde les releves dans un fichier JSONL. La route qui expose
 * le resume lit ce fichier et ne fait aucune requete vers la base.
 */
@Injectable()
export class NeonActivityService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NeonActivityService.name);
  private activeFile: string;
  private readonly intervalMs: number;
  /** Delai maximum d un appel a l API Neon, avant d abandonner le releve. */
  private readonly timeoutMs = 20_000;
  private timer: NodeJS.Timeout | null = null;
  private lastError: string | null = null;
  private running = false;

  constructor(private readonly config: ConfigService) {
    this.activeFile = this.config.get<string>('NEON_ACTIVITY_FILE') ?? DEFAULT_FILE;
    const configured = Number(this.config.get<string>('NEON_ACTIVITY_POLL_MS'));
    this.intervalMs = Number.isFinite(configured) && configured >= 60_000 ? configured : DEFAULT_INTERVAL_MS;
  }

  onModuleInit(): void {
    if (!this.enabled) {
      this.logger.log('Suivi de l activite Neon desactive (configuration incomplete).');
      return;
    }
    void this.poll();
    this.timer = setInterval(() => void this.poll(), this.intervalMs);
    this.timer.unref?.();
    this.logger.log(`Suivi de l activite Neon actif, releve toutes les ${Math.round(this.intervalMs / 60000)} min.`);
  }

  onModuleDestroy(): void {
    if (this.timer !== null) clearInterval(this.timer);
  }

  private get enabled(): boolean {
    return Boolean(this.apiKey) && Boolean(this.projectId) && Boolean(this.endpointId);
  }

  private get apiKey(): string {
    return this.config.get<string>('NEON_API_KEY') ?? '';
  }

  private get projectId(): string {
    return this.config.get<string>('NEON_PROJECT_ID') ?? '';
  }

  private get endpointId(): string {
    return this.config.get<string>('NEON_ENDPOINT_ID') ?? '';
  }

  async poll(now: Date = new Date()): Promise<NeonSample | null> {
    if (!this.enabled || this.running) return null;
    this.running = true;
    try {
      // Sans delai maximum, un appel qui ne rend jamais la main laissait `running`
      // a vrai pour toujours : tous les releves suivants devenaient des non-actions
      // silencieuses, et l echantillonnage s arretait sans une ligne de journal
      // (constate le 31/12 en production, cinq releves puis plus rien).
      const response = await fetch(
        `https://console.neon.tech/api/v2/projects/${this.projectId}/endpoints/${this.endpointId}`,
        {
          headers: { Authorization: `Bearer ${this.apiKey}`, Accept: 'application/json' },
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );
      if (!response.ok) {
        throw new Error(`Neon API ${response.status}`);
      }
      const body = (await response.json()) as {
        endpoint?: { current_state?: string; last_active?: string | null; suspended_at?: string | null };
      };
      const sample = toSample(now, body.endpoint);
      await this.appendSample(sample);
      this.lastError = null;
      return sample;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Releve de l activite Neon impossible : ${this.lastError}`);
      return null;
    } finally {
      this.running = false;
    }
  }

  async summary(windowHours = 24, now: Date = new Date()): Promise<NeonActivitySummary> {
    const samples = await this.readSamples();
    const from = now.getTime() - windowHours * 3600_000;
    const window = samples.filter((sample) => Date.parse(sample.at) >= from);
    const { periods, activeSeconds, idleSeconds } = buildPeriods(window, now);

    return {
      enabled: this.enabled,
      file: this.activeFile,
      samples: window.length,
      windowHours,
      current: window.length > 0 ? window[window.length - 1] : null,
      activeSeconds,
      idleSeconds,
      periods,
      lastError: this.lastError,
    };
  }

  /**
   * Le fichier de releves vit hors du conteneur en production (volume ./state).
   * Ailleurs (preprod servie), le chemin par defaut peut ne pas exister ou ne pas
   * etre inscriptible : dans ce cas on se replie une fois sur un repertoire
   * temporaire, pour que la surveillance enregistre au lieu de rester muette.
   */
  private async appendSample(sample: NeonSample): Promise<void> {
    const line = `${JSON.stringify(sample)}\n`;
    try {
      await mkdir(dirname(this.activeFile), { recursive: true });
      await appendFile(this.activeFile, line, { mode: 0o640 });
      return;
    } catch (error) {
      const fallback = join(tmpdir(), 'alegria', 'neon-activity.jsonl');
      if (this.activeFile === fallback) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Releve Neon : ${this.activeFile} inutilisable (${reason}), repli sur ${fallback}.`);
      this.activeFile = fallback;
    }
    await mkdir(dirname(this.activeFile), { recursive: true });
    await appendFile(this.activeFile, line, { mode: 0o640 });
  }

  private async readSamples(): Promise<NeonSample[]> {
    try {
      const content = await readFile(this.activeFile, 'utf8');
      return content
        .split('\n')
        .filter((line) => line.trim() !== '')
        .flatMap((line) => {
          try {
            return [JSON.parse(line) as NeonSample];
          } catch {
            return [];
          }
        });
    } catch {
      return [];
    }
  }
}

const toSample = (now: Date, endpoint?: { current_state?: string; last_active?: string | null; suspended_at?: string | null }): NeonSample => ({
  at: now.toISOString(),
  state: endpoint?.current_state === 'active' ? 'active' : endpoint?.current_state === 'idle' ? 'idle' : 'unknown',
  lastActiveAt: endpoint?.last_active ?? null,
  suspendedAt: endpoint?.suspended_at ?? null,
});

/**
 * Un releve ne dit que l'instant ou il a ete fait : on prolonge chaque etat
 * jusqu'au releve suivant, et jusqu'a maintenant pour le dernier.
 */
export const buildPeriods = (
  samples: NeonSample[],
  now: Date,
): { periods: NeonPeriod[]; activeSeconds: number; idleSeconds: number } => {
  const periods: NeonPeriod[] = [];
  let activeSeconds = 0;
  let idleSeconds = 0;

  samples.forEach((sample, index) => {
    const from = Date.parse(sample.at);
    const next = samples[index + 1];
    const to = next ? Date.parse(next.at) : now.getTime();
    if (!Number.isFinite(from) || to <= from) return;

    const seconds = Math.round((to - from) / 1000);
    if (sample.state === 'active') activeSeconds += seconds;
    if (sample.state === 'idle') idleSeconds += seconds;

    const previous = periods[periods.length - 1];
    if (previous && previous.state === sample.state) {
      previous.to = new Date(to).toISOString();
      return;
    }
    periods.push({ from: new Date(from).toISOString(), to: new Date(to).toISOString(), state: sample.state });
  });

  return { periods, activeSeconds, idleSeconds };
};
