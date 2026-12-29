import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { PageLayoutComponent } from '../../shared/ui-components';
import {
  FEEDBACK_KIND_LABELS,
  type FeedbackDetail,
  type FeedbackRow,
  type FeedbackStatus,
} from '../../models/models';
import { FeedbackApiService } from '../../services/api.services';

type Filter = { code: '' | FeedbackStatus; label: string };

/**
 * Tableau de suivi, réservé aux administrateurs (module FEEDBACK, niveau Voir ; répondre
 * demande Modifier ; effacer demande Gérer).
 *
 * La colonne de détail s'ouvre à droite sur ordinateur, sous la ligne sur téléphone. Le contexte
 * technique est replié, la capture et l'historique sont là, et le formulaire de réponse change
 * l'état en même temps.
 */
@Component({
  selector: 'app-feedback-board',
  standalone: true,
  imports: [PageLayoutComponent, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './feedback-board.page.html',
  styleUrl: './feedback-board.page.scss',
})
export class FeedbackBoardPage implements OnInit {
  private readonly api = inject(FeedbackApiService);
  protected readonly kindLabels = FEEDBACK_KIND_LABELS;
  protected readonly filters: Filter[] = [
    { code: '', label: 'Tous' },
    { code: 'NEW', label: 'Nouveaux' },
    { code: 'IN_PROGRESS', label: 'En cours' },
    { code: 'FIXED', label: 'Corrigés' },
    { code: 'REJECTED', label: 'Refusés' },
  ];

  protected readonly rows = signal<FeedbackRow[]>([]);
  protected readonly total = signal(0);
  protected readonly newCount = signal(0);
  protected readonly filter = signal<'' | FeedbackStatus>('');
  protected readonly search = signal('');
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly notice = signal('');
  protected readonly detail = signal<FeedbackDetail | null>(null);
  protected readonly reply = signal('');
  protected readonly note = signal('');
  protected readonly saving = signal(false);
  protected readonly confirmingPurge = signal(false);
  protected readonly purged = signal<number | null>(null);

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.api
      .list({ status: this.filter() || undefined, search: this.search() || undefined, pageSize: 50 })
      .subscribe({
        next: (result) => {
          this.rows.set(result.rows);
          this.total.set(result.total);
          this.newCount.set(result.newCount);
          this.loading.set(false);
        },
        error: () => {
          this.error.set('Le tableau de suivi n’a pas pu être chargé.');
          this.loading.set(false);
        },
      });
  }

  protected setFilter(code: '' | FeedbackStatus): void {
    this.filter.set(code);
    this.load();
  }

  protected open(row: FeedbackRow): void {
    this.notice.set('');
    this.api.detail(row.id).subscribe({
      next: (detail) => {
        this.detail.set(detail);
        this.reply.set(detail.adminReply ?? '');
        this.note.set('');
      },
      error: () => this.error.set('Le détail n’a pas pu être ouvert.'),
    });
  }

  protected closeDetail(): void {
    this.detail.set(null);
  }

  /** Répondre et changer l'état d'un même geste : c'est le cas courant. */
  protected answer(status: FeedbackStatus): void {
    const current = this.detail();
    if (!current) return;
    this.saving.set(true);
    this.api
      .update(current.id, {
        status,
        reply: this.reply().trim() || undefined,
        note: this.note().trim() || undefined,
      })
      .subscribe({
        next: (result) => {
          this.saving.set(false);
          this.notice.set(`Signalement ${current.ref} : ${result.statusLabel}.`);
          this.detail.set(null);
          this.load();
        },
        error: () => {
          this.saving.set(false);
          this.error.set('L’enregistrement n’a pas abouti.');
        },
      });
  }

  /** Fin du rassemblement : la seule purge prévue, avec confirmation dans la page. */
  protected purge(): void {
    this.saving.set(true);
    this.api.purge().subscribe({
      next: (result) => {
        this.saving.set(false);
        this.confirmingPurge.set(false);
        this.purged.set(result.deleted);
        this.detail.set(null);
        this.load();
      },
      error: () => {
        this.saving.set(false);
        this.error.set('L’effacement n’a pas abouti.');
      },
    });
  }
}
