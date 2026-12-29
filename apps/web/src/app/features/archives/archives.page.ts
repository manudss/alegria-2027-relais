import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TuiButton } from '@taiga-ui/core';
import { firstValueFrom } from 'rxjs';
import type {
  MailingListArchiveMessage,
  MailingListArchiveThread,
  MyMailingList,
} from '../../models/models';
import { MailingListsApiService } from '../../services/api.services';
import { LoadingSkeletonComponent } from '../../shared/loading-skeleton.component';
import { PageLayoutComponent } from '../../shared/ui-components';

/**
 * Archives des listes, pour un bénévole connecté : ses listes, les fils de la liste choisie,
 * puis les messages d'un fil. Le serveur ne rend que les listes dont on est destinataire :
 * cette page n'ouvre aucun droit par elle-même.
 */
@Component({
  selector: 'app-archives-page',
  standalone: true,
  imports: [PageLayoutComponent, LoadingSkeletonComponent, TuiButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-layout
      title="Archives des listes"
      description="Les échanges de tes listes de diffusion. Chaque liste n'est lisible que par ses membres."
    >
      @if (loading()) {
        <app-loading-skeleton />
      } @else if (error()) {
        <p class="warning" role="alert">Impossible de charger les archives pour le moment.</p>
      } @else if (!lists().length) {
        <p class="empty">
          Aucune liste ne te concerne pour l'instant. Les archives s'ouvrent avec l'arrivée des
          premiers messages.
        </p>
      } @else {
        <section class="panel">
          <h2>Mes listes</h2>
          <div class="row">
            @for (list of lists(); track list.id) {
              <button
                tuiButton
                type="button"
                size="s"
                [appearance]="selected()?.id === list.id ? 'primary' : 'flat'"
                (click)="selectList(list)"
              >
                {{ list.teamName }} · {{ roleLabel(list) }}
              </button>
            }
          </div>
        </section>

        @if (selected(); as list) {
          <section class="panel">
            <h2>Fils de {{ list.teamName }}</h2>
            @if (threadsLoading()) {
              <p class="facts">Lecture des fils…</p>
            } @else if (!threads().length) {
              <p class="empty">Aucun message archivé pour cette liste.</p>
            } @else {
              <ul class="threads">
                @for (thread of threads(); track thread.threadId) {
                  <li>
                    <button tuiButton type="button" size="s" appearance="flat" (click)="selectThread(thread)">
                      {{ thread.subject }}
                    </button>
                    <span class="facts">
                      {{ thread.count }} message(s) · dernier le {{ formatDate(thread.lastAt) }} ·
                      {{ thread.lastFrom }}
                    </span>
                  </li>
                }
              </ul>
            }
          </section>
        }

        @if (thread(); as open) {
          <section class="panel">
            <h2>{{ open.subject }}</h2>
            @if (messagesLoading()) {
              <p class="facts">Lecture des messages…</p>
            } @else {
              @for (message of messages(); track message.messageId) {
                <article class="message">
                  <header>
                    <strong>{{ message.fromName ?? message.from }}</strong>
                    <span class="facts">{{ formatDate(message.sentAt) }}</span>
                  </header>
                  <pre class="body">{{ message.body }}</pre>
                  @if (message.attachments.length) {
                    <p class="facts">
                      Pièces jointes : {{ message.attachments.join(', ') }}
                    </p>
                  }
                </article>
              }
            }
          </section>
        }
      }
    </app-page-layout>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .panel {
        margin-block-end: 1.25rem;
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem;
      }
      .threads {
        list-style: none;
        padding: 0;
        margin: 0;
      }
      .threads li {
        display: flex;
        flex-wrap: wrap;
        gap: 0.6rem;
        align-items: baseline;
        padding-block: 0.25rem;
      }
      .facts {
        color: var(--tui-text-secondary);
        font-size: 0.9rem;
      }
      .message {
        padding: 0.75rem 0;
        border-block-end: 1px solid var(--tui-border-normal);
      }
      .message header {
        display: flex;
        flex-wrap: wrap;
        gap: 0.6rem;
        align-items: baseline;
      }
      .body {
        margin-block: 0.4rem 0;
        white-space: pre-wrap;
        font-family: inherit;
      }
      .empty,
      .warning {
        color: var(--tui-text-secondary);
      }
    `,
  ],
})
export class ArchivesPage {
  private readonly api = inject(MailingListsApiService);

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly lists = signal<readonly MyMailingList[]>([]);
  protected readonly selected = signal<MyMailingList | null>(null);
  protected readonly threads = signal<readonly MailingListArchiveThread[]>([]);
  protected readonly threadsLoading = signal(false);
  protected readonly thread = signal<MailingListArchiveThread | null>(null);
  protected readonly messages = signal<readonly MailingListArchiveMessage[]>([]);
  protected readonly messagesLoading = signal(false);

  constructor() {
    void this.reload();
  }

  protected async reload() {
    try {
      const mine = await firstValueFrom(this.api.mine());
      this.lists.set(mine.lists);
    } catch {
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  protected async selectList(list: MyMailingList) {
    this.selected.set(list);
    this.thread.set(null);
    this.messages.set([]);
    this.threads.set([]);
    this.threadsLoading.set(true);
    try {
      this.threads.set(await firstValueFrom(this.api.archiveThreads(list.id)));
    } catch {
      this.threads.set([]);
    } finally {
      this.threadsLoading.set(false);
    }
  }

  protected async selectThread(thread: MailingListArchiveThread) {
    const list = this.selected();
    if (!list) return;
    this.thread.set(thread);
    this.messages.set([]);
    this.messagesLoading.set(true);
    try {
      this.messages.set(await firstValueFrom(this.api.archiveThread(list.id, thread.threadId)));
    } catch {
      this.messages.set([]);
    } finally {
      this.messagesLoading.set(false);
    }
  }

  protected roleLabel(list: MyMailingList): string {
    return list.role === 'team' ? 'équipe' : 'diffusion';
  }

  protected formatDate(value: string): string {
    return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(
      new Date(value),
    );
  }
}
