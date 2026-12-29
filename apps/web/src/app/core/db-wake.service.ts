import { Injectable, signal } from '@angular/core';

/**
 * Réveil de la base Neon.
 *
 * La base de préproduction se met en veille : la première requête qui la touche attend le
 * redémarrage du calcul, parfois plus longtemps que ce que le navigateur veut bien patienter.
 * L'intranet affichait alors une page vide, sans rien dire.
 *
 * Ce service sonde `/health` (qui exécute un SELECT 1) sans passer par les intercepteurs :
 * une sonde ne doit ni se réessayer elle-même, ni déclencher la navigation des erreurs.
 */
@Injectable({ providedIn: 'root' })
export class DbWakeService {
  /** Vrai pendant qu'on attend que la base réponde. */
  readonly waking = signal(false);
  /** Nombre de sondes infructueuses depuis le début de l'attente. */
  readonly attempts = signal(0);

  private probeInFlight: Promise<boolean> | null = null;

  /** Une sonde, avec un délai court : au-delà, on considère que la base ne répond pas encore. */
  probe(timeoutMs = 4000): Promise<boolean> {
    this.probeInFlight ??= this.runProbe(timeoutMs).finally(() => {
      this.probeInFlight = null;
    });
    return this.probeInFlight;
  }

  /** Attend la base en repollant, jusqu'à obtenir une réponse ou l'annulation. */
  async waitUntilAwake(options: { intervalMs?: number; shouldStop?: () => boolean } = {}): Promise<boolean> {
    const intervalMs = options.intervalMs ?? 2000;
    this.waking.set(true);
    this.attempts.set(0);
    try {
      for (;;) {
        if (options.shouldStop?.()) return false;
        if (await this.probe()) return true;
        this.attempts.update((value) => value + 1);
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
      }
    } finally {
      this.waking.set(false);
    }
  }

  private async runProbe(timeoutMs: number): Promise<boolean> {
    try {
      const response = await fetch('/health', {
        cache: 'no-store',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      return response.ok;
    } catch {
      // Réseau coupé, délai dépassé, base endormie : dans tous les cas, pas encore prête.
      return false;
    }
  }
}
