import { HttpClient } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';

/** Ce que l'API rend sur /api/version. */
interface DeployedVersion {
  number: string | null;
  sha: string | null;
  builtAt: string | null;
  deployedAt: string | null;
  slot: string | null;
  environment: string;
}

/**
 * Page publique qui dit ce qui tourne : version, date de mise en production et slot servi.
 *
 * Elle ne lit rien d'autre que `/api/version`, ne demande pas de compte, et n'invente
 * aucune valeur : ce que l'API ne sait pas reste « inconnu » à l'écran.
 */
@Component({
  standalone: true,
  selector: 'app-version-page',
  template: `
    <main class="version">
      <h1>Version servie</h1>
      @if (error()) {
        <p class="version__error">La version n'a pas pu être lue : {{ error() }}</p>
      } @else if (version(); as v) {
        <dl>
          <dt>Version</dt>
          <dd><code>{{ releaseLabel(v) }}</code></dd>
          <dt>Commit</dt>
          <dd><code>{{ v.sha ?? 'inconnu' }}</code></dd>
          <dt>Mise en production</dt>
          <dd>{{ v.deployedAt ?? 'inconnue' }}</dd>
          <dt>Image construite</dt>
          <dd>{{ v.builtAt ?? 'inconnue' }}</dd>
          <dt>Slot servi</dt>
          <dd>{{ v.slot ?? 'inconnu' }}</dd>
          <dt>Environnement</dt>
          <dd>{{ v.environment }}</dd>
        </dl>
      } @else {
        <p>Lecture en cours…</p>
      }
    </main>
  `,
  styles: [
    `
      .version {
        max-width: 40rem;
        margin: 3rem auto;
        padding: 0 1.5rem;
        font-family: system-ui, sans-serif;
      }
      h1 {
        font-size: 1.4rem;
        margin-bottom: 1.5rem;
      }
      dl {
        display: grid;
        grid-template-columns: max-content 1fr;
        gap: 0.6rem 1.5rem;
      }
      dt {
        font-weight: 600;
      }
      dd {
        margin: 0;
      }
      code {
        word-break: break-all;
      }
      .version__error {
        color: #b00020;
      }
    `,
  ],
})
export class VersionPage implements OnInit {
  /**
   * Le numero incremental d'abord, le commit court ensuite : « 312 · e45af2fc ».
   * Sans numero, on montre le commit court seul plutot qu'un numero invente.
   */
  protected releaseLabel(version: DeployedVersion): string {
    const commit = version.sha ? version.sha.slice(0, 8) : null;
    if (version.number && commit) {
      return `${version.number} · ${commit}`;
    }
    return commit ?? version.number ?? 'inconnue';
  }

  private readonly http = inject(HttpClient);
  protected readonly version = signal<DeployedVersion | null>(null);
  protected readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.http.get<DeployedVersion>('/api/version').subscribe({
      next: (value) => this.version.set(value),
      error: (cause: unknown) => this.error.set(cause instanceof Error ? cause.message : 'erreur réseau'),
    });
  }
}
