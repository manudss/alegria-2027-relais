import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { PageLayoutComponent } from '../../shared/ui-components';
import {
  FEEDBACK_KIND_LABELS,
  feedbackStatusLabel,
  type FeedbackDetail,
  type FeedbackEventView,
  type FeedbackKind,
  type FeedbackRow,
} from '../../models/models';
import { FeedbackApiService } from '../../services/api.services';

/** Ce que dit un événement de l'historique, dans les mots de la personne qui a signalé. */
function eventLabel(kind: FeedbackKind, event: FeedbackEventView): string {
  switch (event.type) {
    case 'CREATED':
      return 'Signalement envoyé';
    case 'REPLY':
      return 'Réponse de l’équipe';
    case 'STATUS': {
      const to = event.toStatus ? feedbackStatusLabel(kind, event.toStatus) : null;
      const from = event.fromStatus ? feedbackStatusLabel(kind, event.fromStatus) : null;
      if (from && to) return `Statut : ${from} → ${to}`;
      return to ? `Statut : ${to}` : 'Mise à jour du suivi';
    }
    case 'VOTE':
      return 'Vote';
    default:
      return 'Mise à jour du suivi';
  }
}

function sizeLabel(bytes: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} o`;
  return `${Math.round(bytes / 1024)} Ko`;
}

/**
 * « Mes signalements » : ce que la personne a envoyé, son état et la réponse de l'équipe.
 * Une ligne s'ouvre au clic (ou au clavier) sur le détail : la page concernée, la capture
 * jointe et l'historique du suivi. Le statut est écrit, jamais seulement coloré.
 */
@Component({
  selector: 'app-my-feedback',
  standalone: true,
  imports: [PageLayoutComponent, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-layout title="Mes signalements">
      <p class="purpose">
        Vos signalements et les réponses de l’équipe. Ouvrez une ligne pour voir le détail.
      </p>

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
            <li class="card" [class.open]="openId() === report.id">
              <button
                type="button"
                class="card-open"
                (click)="toggle(report)"
                [attr.aria-expanded]="openId() === report.id"
                [attr.aria-controls]="'report-' + report.id"
              >
                <span class="card-head">
                  <span class="ref">{{ report.ref }}</span>
                  <span class="kind">{{ kindLabels[report.kind] }}</span>
                  <time [attr.datetime]="report.createdAt">
                    {{ report.createdAt | date: 'dd/MM à HH:mm' }}
                  </time>
                  <span class="status" [attr.data-status]="report.status">{{
                    report.statusLabel
                  }}</span>
                </span>
                <span class="body">{{ report.body }}</span>
                <span class="toggle">
                  {{ openId() === report.id ? 'Masquer le détail' : 'Voir le détail' }}
                </span>
              </button>

              @if (report.adminReply && openId() !== report.id) {
                <div class="reply">
                  <p class="reply-title">Réponse de l’équipe</p>
                  <p>{{ report.adminReply }}</p>
                </div>
              }

              @if (openId() === report.id) {
                <div class="detail" [id]="'report-' + report.id">
                  @if (detailLoading()) {
                    <p class="muted">Chargement du détail…</p>
                  } @else if (detailError()) {
                    <p class="error" role="alert">{{ detailError() }}</p>
                  } @else if (detail(); as shown) {
                    <dl class="facts">
                      <div>
                        <dt>Page</dt>
                        <dd>{{ shown.pagePath || 'Page inconnue' }}</dd>
                      </div>
                      <div>
                        <dt>Envoyé le</dt>
                        <dd>{{ shown.createdAt | date: 'dd/MM/yyyy à HH:mm' }}</dd>
                      </div>
                      @if (shown.appVersion) {
                        <div>
                          <dt>Version</dt>
                          <dd>{{ shown.appVersion }}</dd>
                        </div>
                      }
                    </dl>

                    @if (shown.screenshot) {
                      <p class="shot-line">
                        <a [href]="screenshotUrl(shown)" target="_blank" rel="noopener">
                          Ouvrir la capture ({{ bytesLabel(shown.screenshot.byteSize) }})
                        </a>
                      </p>
                      <a
                        class="shot-link"
                        [href]="screenshotUrl(shown)"
                        target="_blank"
                        rel="noopener"
                      >
                        <img
                          class="shot"
                          [src]="screenshotUrl(shown)"
                          alt="Capture de la page jointe au signalement"
                          loading="lazy"
                        />
                      </a>
                    }

                    @if (shown.adminReply) {
                      <div class="reply">
                        <p class="reply-title">Réponse de l’équipe</p>
                        <p>{{ shown.adminReply }}</p>
                      </div>
                    }

                    @if (history(shown).length) {
                      <p class="history-title">Suivi</p>
                      <ol class="events">
                        @for (event of history(shown); track $index) {
                          <li>
                            <p class="event-head">
                              <time [attr.datetime]="event.at">{{
                                event.at | date: 'dd/MM à HH:mm'
                              }}</time>
                              — {{ label(shown.kind, event) }}
                            </p>
                            @if (event.note) {
                              <p class="note">{{ event.note }}</p>
                            }
                          </li>
                        }
                      </ol>
                    } @else {
                      <p class="muted">Aucun changement pour l’instant.</p>
                    }
                  }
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

      .card.open {
        box-shadow: 0 0.125rem 0.75rem rgba(34, 34, 34, 0.14);
      }

      /* Toute la ligne est la cible : elle s'ouvre au clic comme au clavier. */
      .card-open {
        display: block;
        width: 100%;
        margin: 0;
        padding: 0;
        font: inherit;
        color: inherit;
        text-align: left;
        background: none;
        border: 0;
        cursor: pointer;
      }

      .card-open:focus-visible {
        outline: 2px solid var(--allegria-primary, #d52f57);
        outline-offset: 2px;
        border-radius: 0.375rem;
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
        display: block;
        margin-top: 0.5rem;
      }

      .toggle {
        display: inline-block;
        margin-top: 0.5rem;
        font-size: 0.8125rem;
        font-weight: 600;
        color: var(--allegria-primary, #d52f57);
        text-decoration: underline;
      }

      .detail {
        margin-top: 0.75rem;
        padding-top: 0.75rem;
        border-top: 1px solid rgba(34, 34, 34, 0.1);
      }

      .facts {
        display: flex;
        flex-wrap: wrap;
        gap: 0.25rem 1.5rem;
        margin: 0 0 0.75rem;
        font-size: 0.8125rem;
      }

      .facts dt {
        font-weight: 700;
        color: var(--allegria-muted, #777777);
      }

      .facts dd {
        margin: 0;
        word-break: break-word;
      }

      .shot-line {
        margin: 0 0 0.5rem;
        font-size: 0.875rem;
      }

      .shot-link {
        display: block;
      }

      .shot {
        display: block;
        width: 100%;
        max-height: 22rem;
        object-fit: cover;
        object-position: top;
        border: 1px solid rgba(34, 34, 34, 0.12);
        border-radius: 0.375rem;
      }

      .reply {
        margin-top: 0.75rem;
        padding: 0.625rem 0.75rem;
        background: var(--allegria-bg-alt, #f7f7f9);
        border-left: 3px solid var(--allegria-primary, #d52f57);
        border-radius: 0.375rem;
      }

      .reply p {
        margin: 0;
      }

      .reply-title,
      .history-title {
        margin: 0 0 0.25rem;
        font-size: 0.75rem;
        font-weight: 700;
        text-transform: uppercase;
        color: var(--allegria-muted, #777777);
      }

      .history-title {
        margin-top: 0.875rem;
      }

      .events {
        margin: 0;
        padding-left: 1.125rem;
        font-size: 0.875rem;
      }

      .events li + li {
        margin-top: 0.375rem;
      }

      .event-head {
        margin: 0;
      }

      .note {
        margin: 0.125rem 0 0;
        padding-left: 0.25rem;
        color: var(--allegria-text, #222222);
      }
    `,
  ],
})
export class MyFeedbackPage implements OnInit {
  private readonly api = inject(FeedbackApiService);
  private readonly cache = new Map<number, FeedbackDetail>();
  protected readonly kindLabels = FEEDBACK_KIND_LABELS;
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly reports = signal<FeedbackRow[]>([]);
  protected readonly openId = signal<number | null>(null);
  protected readonly detail = signal<FeedbackDetail | null>(null);
  protected readonly detailLoading = signal(false);
  protected readonly detailError = signal('');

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

  protected toggle(report: FeedbackRow): void {
    if (this.openId() === report.id) {
      this.openId.set(null);
      this.detail.set(null);
      return;
    }
    this.openId.set(report.id);
    this.detailError.set('');
    const cached = this.cache.get(report.id);
    if (cached) {
      this.detail.set(cached);
      this.detailLoading.set(false);
      return;
    }
    this.detail.set(null);
    this.detailLoading.set(true);
    this.api.detail(report.id).subscribe({
      next: (detail) => {
        this.cache.set(report.id, detail);
        if (this.openId() === report.id) {
          this.detail.set(detail);
          this.detailLoading.set(false);
        }
      },
      error: () => {
        if (this.openId() === report.id) {
          this.detailError.set('Le détail de ce signalement n’a pas pu être chargé.');
          this.detailLoading.set(false);
        }
      },
    });
  }

  protected screenshotUrl(report: FeedbackDetail): string {
    return `/api/feedback/${report.id}/screenshot`;
  }

  protected bytesLabel(bytes: number): string {
    return sizeLabel(bytes);
  }

  protected label(kind: FeedbackKind, event: FeedbackEventView): string {
    return eventLabel(kind, event);
  }

  /** Le suivi utile à la personne : les votes des autres ne la concernent pas. */
  protected history(report: FeedbackDetail): FeedbackEventView[] {
    return report.events.filter((event) => event.type !== 'VOTE');
  }
}
