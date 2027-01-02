import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TuiButton } from '@taiga-ui/core';
import { firstValueFrom } from 'rxjs';
import { TuiBadge } from '@taiga-ui/kit';
import type {
  MailingListMembers,
  MailingListOverview,
  MailingListOverviewEntry,
} from '../../models/models';
import {
  MailingListsApiService,
  type MailingListSyncState,
} from '../../services/api.services';
import { LoadingSkeletonComponent } from '../../shared/loading-skeleton.component';
import { PageLayoutComponent } from '../../shared/ui-components';
import { SelectFieldComponent, SelectOption } from '../../shared/select-field.component';

/** Les deux listes d'un même nœud : la discussion d'équipe et la diffusion vers le dessous. */
type NodeGroup = {
  teamId: number;
  teamName: string;
  entries: MailingListOverviewEntry[];
};

type Group = {
  commission: NodeGroup;
  subCommissions: NodeGroup[];
};

const groupByNode = (entries: readonly MailingListOverviewEntry[]): NodeGroup[] => {
  const nodes = new Map<number, NodeGroup>();
  for (const entry of entries) {
    const node = nodes.get(entry.teamId) ?? {
      teamId: entry.teamId,
      teamName: entry.teamName,
      entries: [],
    };
    node.entries.push(entry);
    nodes.set(entry.teamId, node);
  }
  // L'équipe d'abord, la diffusion ensuite : même ordre pour tous les nœuds.
  for (const node of nodes.values()) {
    node.entries.sort((left, right) =>
      left.role === right.role ? left.id - right.id : left.role === 'team' ? -1 : 1,
    );
  }
  return [...nodes.values()];
};

type Draft = { policy: string; audience: string; digest: boolean };

const POLICIES: readonly { value: string; label: string }[] = [
  { value: 'team-discussion', label: "Discussion d'équipe" },
  { value: 'moderated-broadcast', label: 'Diffusion modérée' },
  { value: 'copil-broadcast', label: 'Diffusion COPIL' },
];

const AUDIENCES: readonly { value: string; label: string }[] = [
  { value: 'only-team', label: "L'équipe seule" },
  { value: 'team-and-descendants', label: 'Le nœud et ses sous-commissions' },
  { value: 'preparation-instance', label: 'Responsables du nœud' },
  { value: 'preparation-branch', label: 'Préparation de la branche' },
  { value: 'operational-branch', label: 'Diffusion Jour J de la branche' },
  { value: 'all-volunteers', label: 'Tous les bénévoles' },
];

const REASONS: Record<string, string> = {
  'inactive-team': 'Nœud désactivé',
  'inactive-manager-team': 'Nœud gestionnaire désactivé',
  'day-of-source-unavailable': 'Source Jour J indisponible',
  'no-managers': 'Aucun responsable rattaché',
  'manager-outside-audience': "Un responsable n'est pas dans l'audience",
  'shared-address': 'Adresse partagée par deux bénévoles',
  'unverified-address': 'Sans compte à adresse confirmée',
  'unverified-manager': 'Responsable sans compte à adresse confirmée',
  'equipe-hors-organigramme': "Nœud hors organigramme",
  'gestionnaire-hors-organigramme': 'Gestionnaire hors organigramme',
  'gestionnaire-hors-branche': 'Gestionnaire hors de la branche',
  'espace-adresses-indisponible': "Espace d'adresses non configuré",
  'instantane-incoherent': 'Organigramme incohérent, instantané refusé',
  'noyau-non-configure': 'Noyau Mailman non configuré sur cet environnement',
  'liste-absente-du-noyau': "Cette liste n'existe pas encore dans Mailman",
  'noyau-injoignable': 'Noyau Mailman injoignable pour le moment',
  'lecture-refusee': "Lecture refusée : cette vue est réservée aux administrateurs.",
};

/**
 * Liste les commissions et sous-commissions avec leur adresse de diffusion, leur état et leurs
 * blocages, et pilote la synchronisation Mailman : état réel de la boucle, synchronisation à la
 * demande, reconstruction complète après confirmation. Les messages des listes partent par le
 * serveur de mail de l'installation, et l'écran dit où ils vont plutôt que de le laisser croire.
 */
@Component({
  selector: 'app-mailing-lists',
  standalone: true,
  imports: [SelectFieldComponent, NgTemplateOutlet, PageLayoutComponent, LoadingSkeletonComponent, TuiButton, TuiBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-layout
      title="Listes de diffusion"
      description="Deux adresses par nœud : la discussion de l'équipe et la diffusion vers le dessous, calculées à partir de l'organigramme des bénévoles."
    >
      <div class="actions">
        <button tuiButton type="button" size="m" (click)="reload()">Actualiser</button>
        <button
          tuiButton
          type="button"
          size="m"
          appearance="secondary"
          [disabled]="busy()"
          (click)="installReference()"
        >
          Installer les listes de référence
        </button>
      </div>

      @if (message()) {
        <p class="message" role="status">{{ message() }}</p>
      }

      @if (overview(); as data) {
        @if (!data.namespace.ready) {
          <p class="warning" role="alert">
            Espace d'adresses non configuré ({{ data.namespace.error }}). Les alias ne peuvent pas
            être calculés, donc aucune liste ne peut être ouverte.
          </p>
        } @else {
          <p class="namespace">
            Domaine des listes : <code>{{ data.namespace.domain }}</code>
            @if (data.namespace.instance) {
              <span> · recette « {{ data.namespace.instance }} »</span>
            }
          </p>
        }

        <p class="notice">
          Les messages des listes partent par le serveur de mail de l'installation, qui les remet
          aux adresses des membres ; sur la préprod, les adresses de recette sont capturées dans
          Mailpit au lieu d'être remises. Cet écran installe les listes dans Mailman et tient leurs
          membres à jour : les effectifs affichés sont calculés depuis l'organigramme,
          l'inscription réellement enregistrée se lit liste par liste, et ses noms et adresses ne
          s'affichent que pour un administrateur.
        </p>

        <section class="sync">
          <h2>Synchronisation Mailman</h2>
          @if (syncState(); as sync) {
            <p class="facts">
              @if (!sync.enabled) {
                La synchronisation n'est pas activée sur cet environnement : aucune liste ne peut
                être installée dans Mailman.
              } @else if (!sync.lastPassAt) {
                La boucle est activée mais n'a encore jamais tourné.
              } @else if (sync.stale) {
                La boucle s'est arrêtée : dernier passage le {{ formatDate(sync.lastPassAt) }}.
              } @else {
                Boucle active, dernier passage le {{ formatDate(sync.lastPassAt) }} ({{
                  sync.lastStatus ?? 'inconnu'
                }}), toutes les {{ sync.intervalSeconds }} secondes.
              }
            </p>
          } @else {
            <p class="facts">État de la boucle indisponible pour le moment.</p>
          }

          <p class="facts">
            À installer : {{ recap().ready }} liste(s) ouverte(s) et prête(s) ·
            {{ recap().recipients }} destinataire(s) ·
            {{ recap().excluded }} personne(s) sans compte confirmé ·
            {{ recap().blocked }} liste(s) bloquée(s).
          </p>

          <div class="row-actions">
            <button
              tuiButton
              type="button"
              size="s"
              [disabled]="busy() || !syncEnabled()"
              (click)="requestSync('sync')"
            >
              Synchroniser maintenant
            </button>
            <button
              tuiButton
              type="button"
              size="s"
              appearance="secondary"
              [disabled]="busy() || !syncEnabled()"
              (click)="startRecreate()"
            >
              Tout recréer
            </button>
          </div>

          @if (confirmingRecreate()) {
            <div class="confirm" role="group" aria-label="Confirmer la reconstruction">
              <p>
                Tout recréer réinstalle dans Mailman les {{ recap().ready }} liste(s) ouverte(s) et
                prête(s) et réécrit leurs {{ recap().recipients }} destinataire(s). Les listes
                fermées ou bloquées ne sont pas touchées, aucune liste n'est supprimée du noyau.
              </p>
              <div class="row-actions">
                <button tuiButton type="button" size="s" [disabled]="busy()" (click)="confirmRecreate()">
                  Confirmer la reconstruction
                </button>
                <button tuiButton type="button" size="s" appearance="flat" (click)="cancelRecreate()">
                  Annuler
                </button>
              </div>
            </div>
          }

          @if (lastRuns().length) {
            <ul class="runs">
              @for (run of lastRuns(); track run.id) {
                <li>
                  {{ run.mode === 'recreate' ? 'Reconstruction' : 'Synchronisation' }} demandée le
                  {{ formatDate(run.requestedAt) }} : {{ run.status }},
                  {{ run.listsDone }}/{{ run.listsTotal }} liste(s)
                  @if (run.errorCode) {
                    · {{ run.errorCode }}
                  }
                </li>
              }
            </ul>
          }
        </section>

        @if (data.candidates.length) {
          <form class="creator" (submit)="createList($event)">
            <app-select-field
              label="Ajouter une liste sur"
              icon="@tui.list"
              testId="noeud-nouvelle-liste"
              [options]="candidateOptions()"
              [value]="candidate() ?? 0"
              (valueChange)="candidate.set($event || null)"
            />
            <button tuiButton type="submit" size="s" [disabled]="busy()">Créer la liste</button>
          </form>
        }

        <p class="totals">
          {{ data.totals.configured }} listes · {{ data.totals.ready }} prêtes ·
          {{ data.totals.blocked }} bloquées · {{ data.totals.enabled }} ouvertes
        </p>

        <section class="group">
          <h2>Pilotage</h2>
          @for (node of copil(); track node.teamId) {
            @for (entry of node.entries; track entry.id) {
              <ng-container
                [ngTemplateOutlet]="row"
                [ngTemplateOutletContext]="{ $implicit: entry }"
              />
            }
          }
          @if (!copil().length) {
            <p class="empty">Aucune liste de pilotage installée.</p>
          }
        </section>

        @for (group of groups(); track group.commission.teamId) {
          <section class="group">
            <h2>{{ group.commission.teamName }}</h2>
            @for (entry of group.commission.entries; track entry.id) {
              <ng-container
                [ngTemplateOutlet]="row"
                [ngTemplateOutletContext]="{ $implicit: entry }"
              />
            }
            @for (child of group.subCommissions; track child.teamId) {
              <div class="child">
                @for (entry of child.entries; track entry.id) {
                  <ng-container
                    [ngTemplateOutlet]="row"
                    [ngTemplateOutletContext]="{ $implicit: entry }"
                  />
                }
              </div>
            }
          </section>
        }
      } @else if (loading()) {
        <app-loading-skeleton variant="cards" />
      } @else if (error()) {
        <p class="warning" role="alert">Impossible de charger les listes. Réessaie dans un instant.</p>
      }

      <ng-template #row let-entry>
        <article class="list" [class.list--blocked]="entry.blocked.length > 0">
          <header>
            <div class="identity">
              <strong>{{ entry.teamName }}</strong>
              <span class="role">{{ roleLabel(entry.role) }}</span>
              <code>{{ entry.address ?? entry.localPart }}</code>
            </div>
            <div class="badges">
              @if (entry.enabled) {
                <span tuiBadge appearance="positive">Ouverte</span>
              } @else if (entry.ready) {
                <span tuiBadge appearance="info">Prête</span>
              } @else {
                <span tuiBadge appearance="negative">Bloquée</span>
              }
            </div>
          </header>

          <p class="facts">{{ roleHelp(entry.role) }}</p>

          <p class="facts">
            {{ policyLabel(entry.policy) }} · {{ audienceLabel(entry.audience) }} ·
            @if (entry.recipients !== null) {
              {{ entry.recipients }} destinataires
            } @else {
              destinataires indisponibles
            }
            · {{ entry.managers }} responsable(s) · récapitulatif quotidien proposé
          </p>

          @if (entry.excluded.length) {
            <p class="excluded">
              @for (reason of entry.excluded; track reason.reason) {
                {{ reasonLabel(reason.reason) }} : {{ reason.count }}
              }
            </p>
          }

          @if (entry.blocked.length) {
            <ul class="blocked">
              @for (reason of entry.blocked; track reason.reason) {
                <li>{{ reasonLabel(reason.reason) }} ({{ reason.count }})</li>
              }
            </ul>
          }

          <div class="row-actions">
            <button tuiButton type="button" size="s" appearance="flat" (click)="startEdit(entry)">
              Régler
            </button>
            <button
              tuiButton
              type="button"
              size="s"
              appearance="flat"
              [disabled]="busy() || (!entry.enabled && !entry.ready)"
              (click)="toggle(entry)"
            >
              {{ entry.enabled ? "Fermer l'envoi" : "Ouvrir l'envoi" }}
            </button>
            <button
              tuiButton
              type="button"
              size="s"
              appearance="flat"
              (click)="showMembers(entry)"
            >
              Membres dans Mailman
            </button>
          </div>

          @if (membersFor() === entry.id) {
            <div class="roster-block">
              @if (membersBusy()) {
                <p class="facts">Lecture de l'inscription dans le noyau…</p>
              } @else {
                @if (members(); as roster) {
                  @if (!roster.available) {
                    <p class="warning" role="alert">{{ reasonLabel(roster.reason ?? '') }}</p>
                  } @else {
                    <p class="facts">
                      Inscription lue dans Mailman pour <code>{{ roster.address }}</code> :
                      {{ roster.members.length }} entrée(s), lecture seule.
                    </p>
                    @if (!roster.members.length) {
                      <p class="empty">Aucune inscription dans le noyau pour cette liste.</p>
                    } @else {
                      <ul class="roster">
                        @for (member of roster.members; track member.email) {
                          <li>
                            {{ member.name ?? 'sans nom' }} ·
                            <code>{{ member.email }}</code> · {{ memberRoleLabel(member.role) }} ·
                            {{ deliveryLabel(member.delivery) }}
                          </li>
                        }
                      </ul>
                      @if (roster.truncated) {
                        <p class="facts">Affichage limité à 500 entrées.</p>
                      }
                      @if (roster.unsubscribed.length) {
                        <p class="facts">Désabonnés (intranet, absents du roster) :</p>
                        <ul class="roster">
                          @for (left of roster.unsubscribed; track left.volunteerId) {
                            <li>
                              {{ left.name ?? 'sans nom' }} ·
                              <code>{{ left.email ?? 'sans adresse confirmée' }}</code>
                            </li>
                          }
                        </ul>
                      }
                    }
                  }
                }
              }
            </div>
          }

          @if (editing() === entry.id) {
            <form class="editor" (submit)="save($event, entry)">
              <app-select-field
                label="Politique"
                testId="politique-liste"
                [options]="policyOptions"
                [value]="draft().policy"
                (valueChange)="setDraft('policy', $event)"
              />
              <app-select-field
                label="Audience"
                testId="audience-liste"
                [options]="audienceOptions"
                [value]="draft().audience"
                (valueChange)="setDraft('audience', $event)"
              />
              <app-select-field
                label="Récapitulatif"
                testId="recapitulatif-liste"
                [options]="digestOptions"
                [value]="draft().digest"
                (valueChange)="setDigest($event === true)"
              />
              <div class="editor-actions">
                <button tuiButton type="submit" size="s" [disabled]="busy()">Enregistrer</button>
                <button tuiButton type="button" size="s" appearance="flat" (click)="cancelEdit()">
                  Annuler
                </button>
              </div>
            </form>
          }
        </article>
      </ng-template>
    </app-page-layout>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
        margin-block-end: 1rem;
      }
      .message {
        color: var(--tui-text-positive);
      }
      .warning {
        padding: 0.75rem 1rem;
        border-radius: 0.75rem;
        background: var(--tui-background-accent-opposite-hover);
      }
      .namespace,
      .totals {
        color: var(--tui-text-secondary);
      }
      .notice {
        padding: 0.75rem 1rem;
        border-radius: 0.75rem;
        background: var(--tui-background-neutral-1);
      }
      .group {
        margin-block-start: 1.5rem;
      }
      .group h2 {
        font-size: 1.05rem;
        margin-block: 0 0.5rem;
      }
      .list {
        padding: 0.85rem 1rem;
        border: 1px solid var(--tui-border-normal);
        border-radius: 0.75rem;
        margin-block-end: 0.5rem;
      }
      .list--blocked {
        border-color: var(--tui-border-error);
      }
      .list header {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
        align-items: baseline;
        justify-content: space-between;
      }
      .identity {
        display: flex;
        flex-wrap: wrap;
        gap: 0.6rem;
        align-items: baseline;
      }
      .identity code {
        font-size: 0.85rem;
        color: var(--tui-text-secondary);
      }
      .facts {
        margin-block: 0.35rem 0;
        color: var(--tui-text-secondary);
        font-size: 0.9rem;
      }
      .excluded {
        margin-block: 0.25rem 0;
        font-size: 0.85rem;
        color: var(--tui-text-secondary);
      }
      .blocked {
        margin-block: 0.35rem 0;
        padding-inline-start: 1.1rem;
        color: var(--tui-text-negative);
        font-size: 0.9rem;
      }
      .row-actions {
        display: flex;
        gap: 0.25rem;
        margin-block-start: 0.35rem;
      }
      .child {
        margin-inline-start: 1.25rem;
      }
      .editor {
        display: flex;
        flex-wrap: wrap;
        gap: 0.75rem;
        align-items: end;
        margin-block-start: 0.5rem;
        padding-block-start: 0.5rem;
        border-block-start: 1px dashed var(--tui-border-normal);
      }
      .editor label {
        display: grid;
        gap: 0.25rem;
        font-size: 0.85rem;
      }
      .editor select {
        padding: 0.35rem 0.5rem;
        border-radius: 0.5rem;
        border: 1px solid var(--tui-border-normal);
        background: var(--tui-background-base);
      }
      .editor .check {
        display: flex;
        gap: 0.4rem;
        align-items: center;
      }
      .creator {
        display: flex;
        flex-wrap: wrap;
        gap: 0.75rem;
        align-items: end;
        padding: 0.75rem 1rem;
        border: 1px dashed var(--tui-border-normal);
        border-radius: 0.75rem;
        margin-block: 0.75rem;
      }
      .creator label {
        display: grid;
        gap: 0.25rem;
        font-size: 0.85rem;
      }
      .creator select {
        padding: 0.35rem 0.5rem;
        border-radius: 0.5rem;
        border: 1px solid var(--tui-border-normal);
        background: var(--tui-background-base);
      }
      .editor-actions {
        display: flex;
        gap: 0.25rem;
      }
      .empty {
        color: var(--tui-text-secondary);
      }
      .role {
        padding: 0.05rem 0.45rem;
        border-radius: 999px;
        background: var(--tui-background-neutral-1);
        font-size: 0.8rem;
      }
      .roster-block {
        margin-block-start: 0.5rem;
        padding-block-start: 0.5rem;
        border-block-start: 1px dashed var(--tui-border-normal);
      }
      .roster {
        margin-block: 0.35rem 0;
        padding-inline-start: 1.1rem;
        font-size: 0.9rem;
      }
    `,
  ],
})
export class MailingListsPage {
  private readonly api = inject(MailingListsApiService);

  protected readonly overview = signal<MailingListOverview | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly busy = signal(false);
  protected readonly editing = signal<number | null>(null);
  protected readonly draft = signal<Draft>({
    policy: 'moderated-broadcast',
    audience: 'team-and-descendants',
    digest: false,
  });
  protected readonly message = signal('');
  protected readonly candidate = signal<number | null>(null);
  protected readonly syncState = signal<MailingListSyncState | null>(null);
  protected readonly confirmingRecreate = signal(false);
  protected readonly membersFor = signal<number | null>(null);
  protected readonly members = signal<MailingListMembers | null>(null);
  protected readonly membersBusy = signal(false);

  protected readonly syncEnabled = computed(() => this.syncState()?.enabled === true);
  protected readonly lastRuns = computed(() => (this.syncState()?.runs ?? []).slice(0, 3));

  /** Ce qu'une synchronisation installerait maintenant, sans toucher au noyau. */
  protected readonly recap = computed(() => {
    const lists = this.overview()?.lists ?? [];
    const open = lists.filter((entry) => entry.enabled && entry.ready);
    return {
      ready: open.length,
      recipients: open.reduce((total, entry) => total + (entry.recipients ?? 0), 0),
      excluded: lists.reduce(
        (total, entry) => total + entry.excluded.reduce((sum, reason) => sum + reason.count, 0),
        0,
      ),
      blocked: lists.filter((entry) => entry.blocked.length > 0).length,
    };
  });

  /** Memes choix, en options Taiga UI : aucun select natif sur cet ecran. */
  protected readonly policyOptions: readonly SelectOption<string>[] = POLICIES.map((policy) => ({
    value: policy.value,
    label: policy.label,
  }));
  protected readonly audienceOptions: readonly SelectOption<string>[] = AUDIENCES.map((audience) => ({
    value: audience.value,
    label: audience.label,
  }));
  /** Recapitulatif quotidien : le choix par personne existe deja, ce reglage est celui de la liste. */
  protected readonly digestOptions: readonly SelectOption<boolean>[] = [
    { value: false, label: 'Envoi immédiat' },
    { value: true, label: 'Récapitulatif quotidien' },
  ];

  protected readonly copil = computed(() =>
    groupByNode((this.overview()?.lists ?? []).filter((entry) => entry.teamKind === 'COPIL')),
  );
  protected readonly groups = computed<Group[]>(() => {
    const lists = this.overview()?.lists ?? [];
    const commissions = groupByNode(lists.filter((entry) => entry.teamKind === 'COMMISSION'));
    const subCommissions = groupByNode(
      lists.filter((entry) => entry.teamKind === 'SUB_COMMISSION'),
    );
    return commissions.map((commission) => ({
      commission,
      subCommissions: subCommissions.filter((node) => {
        const parent = lists.find((entry) => entry.teamId === node.teamId)?.parentTeamId;
        return parent === commission.teamId;
      }),
    }));
  });

  constructor() {
    void this.reload();
  }

  protected async reload() {
    this.loading.set(true);
    this.error.set(false);
    // Les deux lectures partent ensemble ; l'etat de la boucle est un complement, il ne peut
    // jamais empecher la page de s'afficher ni la rendre muette s'il manque.
    void this.refreshSync();
    try {
      const data = await firstValueFrom(this.api.overview());
      this.overview.set(data);
      this.candidate.set(data.candidates[0]?.teamId ?? null);
    } catch {
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  private async refreshSync() {
    try {
      this.syncState.set(await firstValueFrom(this.api.syncStatus()));
    } catch {
      this.syncState.set(null);
    }
  }

  /** Demande une synchronisation ou une reconstruction ; la boucle fait le reste. */
  protected async requestSync(mode: 'sync' | 'recreate') {
    this.busy.set(true);
    this.message.set('');
    try {
      const result = await firstValueFrom(this.api.requestSync(mode));
      this.confirmingRecreate.set(false);
      this.message.set(
        mode === 'sync'
          ? `Synchronisation demandée pour ${result.lists} liste(s).`
          : `Reconstruction demandée pour ${result.lists} liste(s).`,
      );
      await this.reload();
    } catch (error) {
      const code = (error as { error?: { message?: string } }).error?.message;
      this.message.set(
        code === 'synchronisation-non-activee'
          ? "La synchronisation n'est pas activée sur cet environnement : la demande est refusée."
          : 'La demande a été refusée.',
      );
    } finally {
      this.busy.set(false);
    }
  }

  protected startRecreate() {
    this.message.set('');
    this.confirmingRecreate.set(true);
  }

  protected cancelRecreate() {
    this.confirmingRecreate.set(false);
  }

  protected async confirmRecreate() {
    await this.requestSync('recreate');
  }

  protected formatDate(value: string | null): string {
    if (!value) return 'date inconnue';
    return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(
      new Date(value),
    );
  }

  /** Noeuds sans liste, proposes a la creation. */
  protected readonly candidateOptions = computed<readonly SelectOption<number>[]>(() =>
    (this.overview()?.candidates ?? []).map((choice) => ({
      value: choice.teamId,
      label: `${choice.name} (${this.kindLabel(choice.kind)})`,
    })),
  );

  protected async createList(event: Event) {
    event.preventDefault();
    const teamId = this.candidate();
    if (teamId === null) return;
    this.busy.set(true);
    this.message.set('');
    try {
      const created = await firstValueFrom(this.api.create(teamId));
      this.message.set(`Liste créée : ${created.localPart}.`);
      await this.reload();
    } catch {
      this.message.set('La création a été refusée : ce nœud est peut-être déjà équipé.');
    } finally {
      this.busy.set(false);
    }
  }

  protected kindLabel(kind: string): string {
    return (
      { COPIL: 'pilotage', COMMISSION: 'commission', SUB_COMMISSION: 'sous-commission', TEAM: 'équipe Jour J' } as Record<string, string>
    )[kind] ?? kind;
  }

  protected async installReference() {
    this.busy.set(true);
    this.message.set('');
    try {
      const result = await firstValueFrom(this.api.installReference());
      this.message.set(
        result.created === 0
          ? 'Toutes les listes de référence existent déjà.'
          : `${result.created} liste(s) de référence installée(s).`,
      );
      await this.reload();
    } catch {
      this.message.set("L'installation des listes de référence a échoué.");
    } finally {
      this.busy.set(false);
    }
  }

  protected async toggle(entry: MailingListOverviewEntry) {
    this.busy.set(true);
    this.message.set('');
    try {
      await firstValueFrom(this.api.setEnabled(entry.id, !entry.enabled));
      this.message.set(
        entry.enabled ? `Envoi fermé pour ${entry.teamName}.` : `Envoi ouvert pour ${entry.teamName}.`,
      );
      await this.reload();
    } catch (error) {
      const reasons = (error as { error?: { reasons?: { reason: string }[] } }).error?.reasons;
      this.message.set(
        reasons?.length
          ? `Impossible d'ouvrir : ${reasons.map((item) => this.reasonLabel(item.reason)).join(', ')}.`
          : "Le changement d'état a échoué.",
      );
    } finally {
      this.busy.set(false);
    }
  }

  protected startEdit(entry: MailingListOverviewEntry) {
    this.editing.set(entry.id);
    this.draft.set({
      policy: entry.policy,
      audience: entry.audience,
      digest: entry.weeklyDigestEnabled,
    });
  }

  protected cancelEdit() {
    this.editing.set(null);
  }

  protected setDraft(field: 'policy' | 'audience', value: string | null) {
    if (!value) return;
    this.draft.update((draft) => ({ ...draft, [field]: value }));
  }

  protected setDigest(value: boolean) {
    this.draft.update((draft) => ({ ...draft, digest: value }));
  }

  protected async save(event: Event, entry: MailingListOverviewEntry) {
    event.preventDefault();
    this.busy.set(true);
    this.message.set('');
    try {
      await firstValueFrom(
        this.api.update(entry.id, {
          policy: this.draft().policy,
          audience: this.draft().audience,
          weeklyDigestEnabled: this.draft().digest,
        }),
      );
      this.editing.set(null);
      this.message.set(`Réglage enregistré pour ${entry.teamName}.`);
      await this.reload();
    } catch {
      this.message.set('Ce réglage est refusé : politique et audience ne vont pas ensemble.');
    } finally {
      this.busy.set(false);
    }
  }

  /** Lit l'inscription réelle dans le noyau ; referme la divulgation au second clic. */
  protected async showMembers(entry: MailingListOverviewEntry) {
    if (this.membersFor() === entry.id) {
      this.membersFor.set(null);
      this.members.set(null);
      return;
    }
    this.membersFor.set(entry.id);
    this.members.set(null);
    this.membersBusy.set(true);
    try {
      this.members.set(await firstValueFrom(this.api.members(entry.id)));
    } catch {
      this.members.set({
        address: entry.address ?? entry.localPart,
        source: 'mailman',
        available: false,
        reason: 'lecture-refusee',
        members: [],
        unsubscribed: [],
        truncated: false,
      });
    } finally {
      this.membersBusy.set(false);
    }
  }

  protected roleLabel(role: 'team' | 'broadcast'): string {
    return role === 'team' ? 'Équipe' : 'Diffusion';
  }

  protected roleHelp(role: 'team' | 'broadcast'): string {
    return role === 'team'
      ? "Discussion du nœud : les membres reçoivent, et n'importe qui peut écrire, y compris depuis l'extérieur, sans modération."
      : 'Diffusion : seuls les responsables écrivent, le nœud et tout ce qui est rattaché reçoivent.';
  }

  /** `plaintext_digests` : le membre recoit le recapitulatif quotidien. */
  protected deliveryLabel(delivery: string | null): string {
    if (!delivery) return 'livraison inconnue';
    return delivery === 'regular' ? 'immédiat' : 'récapitulatif';
  }

  protected memberRoleLabel(role: 'member' | 'owner' | 'moderator'): string {
    return { member: 'membre', owner: 'propriétaire', moderator: 'modérateur' }[role];
  }

  protected policyLabel(policy: string): string {
    return POLICIES.find((item) => item.value === policy)?.label ?? policy;
  }

  protected audienceLabel(audience: string): string {
    return AUDIENCES.find((item) => item.value === audience)?.label ?? audience;
  }

  protected reasonLabel(reason: string): string {
    return REASONS[reason] ?? reason;
  }
}
