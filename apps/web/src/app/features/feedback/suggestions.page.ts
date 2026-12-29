import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { PageLayoutComponent } from '../../shared/ui-components';
import { FEEDBACK_KIND_LABELS, type FeedbackRow } from '../../models/models';
import { FeedbackApiService } from '../../services/api.services';

/**
 * La liste votable : les idées des bénévoles, classées par votes, un +1 par personne.
 * Le texte et l'état public sont visibles ; l'identité de l'auteur ne l'est jamais.
 */
@Component({
  selector: 'app-suggestions',
  standalone: true,
  imports: [PageLayoutComponent, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './suggestions.page.html',
  styleUrl: './suggestions.page.scss',
})
export class SuggestionsPage implements OnInit {
  private readonly api = inject(FeedbackApiService);
  protected readonly kindLabels = FEEDBACK_KIND_LABELS;
  protected readonly rows = signal<FeedbackRow[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');

  ngOnInit(): void {
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.api.suggestions().subscribe({
      next: (rows) => {
        this.rows.set(rows);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('Les suggestions n’ont pas pu être chargées.');
        this.loading.set(false);
      },
    });
  }

  /** Le vote est un bouton, pas un compteur : on peut retirer son +1. */
  protected vote(row: FeedbackRow): void {
    this.api.vote(row.id).subscribe({
      next: (result) => {
        this.rows.update((list) =>
          list
            .map((item) =>
              item.id === row.id
                ? { ...item, voteCount: result.voteCount, votedByMe: result.voted }
                : item,
            )
            .sort((a, b) => b.voteCount - a.voteCount),
        );
      },
      error: () => this.error.set('Le vote n’a pas abouti.'),
    });
  }
}
