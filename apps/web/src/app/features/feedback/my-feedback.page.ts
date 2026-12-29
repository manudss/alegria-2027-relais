import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { PageLayoutComponent } from '../../shared/ui-components';
import { FEEDBACK_KIND_LABELS, type FeedbackRow } from '../../models/models';
import { FeedbackApiService } from '../../services/api.services';

/**
 * « Mes signalements » : ce que la personne a envoyé, son état et la réponse de l'équipe.
 * La réponse est dans la carte, sans avoir à ouvrir un fil. Le statut est écrit, jamais
 * seulement coloré.
 */
@Component({
  selector: 'app-my-feedback',
  standalone: true,
  imports: [PageLayoutComponent, DatePipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-layout title="Mes signalements">
      <p class="purpose">Vos signalements et les réponses de l’équipe.</p>

      @if (loading()) {
        <p class="muted">Chargement…</p>
      } @else if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      } @else if (reports().length === 0) {
        <p class="empty">
          Rien pour l’instant. Si quelque chose bloque, signalez-le : le contexte de la page part
          avec.
        </p>
      } @else {
        <ul class="cards">
          @for (report of reports(); track report.id) {
            <li class="card">
              <header class="card-head">
                <span class="ref">{{ report.ref }}</span>
                <span class="kind">{{ kindLabels[report.kind] }}</span>
                <time [attr.datetime]="report.createdAt">
                  {{ report.createdAt | date: 'dd/MM à HH:mm' }}
                </time>
                <span class="status" [attr.data-status]="report.status">{{ report.statusLabel }}</span>
              </header>
              <p class="body">{{ report.body }}</p>
              @if (report.adminReply) {
                <div class="reply">
                  <p class="reply-title">Réponse de l’équipe</p>
                  <p>{{ report.adminReply }}</p>
                </div>
              }
            </li>
          }
        </ul>
      }
    </app-page-layout>
  `,
  styles: [
    `
      .purpose,
      .muted {
        color: var(--allegria-muted, #777777);
      }

      .empty {
        padding: 1rem;
        background: var(--allegria-bg-alt, #f7f7f9);
        border-radius: 0.5rem;
      }

      .error {
        color: #b3261e;
      }

      .cards {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .card {
        padding: 0.875rem 1rem;
        background: var(--allegria-bg, #ffffff);
        border-radius: 0.5rem;
        box-shadow: 0 0.125rem 0.5rem rgba(34, 34, 34, 0.08);
      }

      .card-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem;
        font-size: 0.8125rem;
        color: var(--allegria-muted, #777777);
      }

      .ref {
        font-weight: 600;
        color: var(--allegria-text, #222222);
      }

      .status {
        margin-left: auto;
        padding: 0.125rem 0.5rem;
        font-weight: 600;
        color: var(--allegria-text, #222222);
        background: var(--allegria-bg-alt, #f7f7f9);
        border-radius: 999px;
      }

      .status[data-status='NEW'] {
        color: #ffffff;
        background: var(--allegria-primary, #d52f57);
      }

      .status[data-status='IN_PROGRESS'] {
        color: #5a3c00;
        background: #fde7c3;
      }

      .status[data-status='FIXED'] {
        color: #14532d;
        background: #d8f3e0;
      }

      .body {
        margin: 0.5rem 0 0;
      }

      .reply {
        margin-top: 0.625rem;
        padding: 0.625rem 0.75rem;
        background: var(--allegria-bg-alt, #f7f7f9);
        border-left: 3px solid var(--allegria-primary, #d52f57);
        border-radius: 0.375rem;
      }

      .reply p {
        margin: 0;
      }

      .reply-title {
        margin-bottom: 0.25rem;
        font-size: 0.75rem;
        font-weight: 700;
        text-transform: uppercase;
        color: var(--allegria-muted, #777777);
      }
    `,
  ],
})
export class MyFeedbackPage implements OnInit {
  private readonly api = inject(FeedbackApiService);
  protected readonly kindLabels = FEEDBACK_KIND_LABELS;
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly reports = signal<FeedbackRow[]>([]);

  ngOnInit(): void {
    this.api.mine().subscribe({
      next: (rows) => {
        this.reports.set(rows);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('Vos signalements n’ont pas pu être chargés.');
        this.loading.set(false);
      },
    });
  }
}
