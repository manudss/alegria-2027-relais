import { ChangeDetectionStrategy, Component } from '@angular/core';
import { STATUS_PAGE_URL } from '@mej-allegria/shared';

/**
 * Pied de page commun de l'intranet : un seul lien, l'état public des services.
 *
 * Il vit hors de la coque pour être posé aussi sur les pages publiques (connexion,
 * version servie), qui n'ont ni menu ni bandeau.
 */
@Component({
  selector: 'app-status-footer',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <footer class="status-footer">
      <a
        [href]="statusUrl"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Statut des services (ouvre un nouvel onglet)"
        >Statut des services</a
      >
    </footer>
  `,
  styles: [
    `
      .status-footer {
        padding: 1rem 1.25rem 1.25rem;
        text-align: center;
        font-size: 0.8125rem;
        color: var(--appearance-muted, #6f666f);
      }

      .status-footer a {
        color: inherit;
        text-decoration: underline;
        text-underline-offset: 0.15em;
      }

      .status-footer a:hover,
      .status-footer a:focus-visible {
        color: var(--appearance-text, #241d24);
      }
    `,
  ],
})
export class StatusFooterComponent {
  protected readonly statusUrl = STATUS_PAGE_URL;
}
