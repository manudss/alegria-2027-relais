import { ConfirmDialogService } from '../../shared/confirm-dialog.service';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { form, required, submit } from '@angular/forms/signals';
import { finalize } from 'rxjs';
import { MyAccessService } from '../../core/my-access.service';
import {
  Volunteer,
  VolunteerTeam,
  VolunteerTeamKind,
  VolunteerTeamMember,
  VolunteerTeamOrganizationEntry,
  VolunteerTeamPayload,
} from '../../models/models';
import {
  VolunteerTeamMembershipsApiService,
  VolunteerTeamsApiService,
  VolunteersApiService,
} from '../../services/api.services';
import { SHARED_IMPORTS } from '../../shared/shared-imports';
import { DataTableColumn } from '../../shared/data-table';
import { SelectFieldComponent, SelectOption } from '../../shared/select-field.component';
import { MarkdownEditorComponent } from '../../shared/rich-text/markdown-editor.component';
import { RichTextComponent } from '../../shared/rich-text/rich-text.component';

function formatDateTime(datetimeStr: string | undefined): string {
  if (!datetimeStr) return '—';
  const date = new Date(datetimeStr);
  if (isNaN(date.getTime())) return '—';
  return (
    date.toLocaleDateString('fr-FR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }) +
    ' ' +
    date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  );
}

/** Places d'un nœud dans l'organigramme, telles que l'écran les nomme. */
const KIND_LABELS: Record<VolunteerTeamKind, string> = {
  COPIL: 'COPIL',
  COMMISSION: 'Commission',
  SUB_COMMISSION: 'Sous-commission',
  TEAM: 'Équipe Jour J',
};

/** Ce que l'API répond quand une suppression emporterait autre chose que le nœud. */
const REFUSALS: Record<string, string> = {
  'noeud-avec-sous-noeuds':
    'Cette commission porte encore des sous-commissions. Retirez-les ou rattachez-les ailleurs avant de la supprimer.',
  'noeud-avec-membres':
    'Des personnes sont encore rattachées à cette commission. Retirez-les avant de la supprimer.',
  'noeud-avec-listes':
    'Cette commission porte encore une liste de diffusion. La liste doit être détachée avant la suppression.',
  'code-reserve-administration': "Le code d'une commission se change à l'administration.",
  'statut-reserve-administration': "Le statut d'une commission se change à l'administration.",
  'type-reserve-administration': "Le type d'équipe se change à l'administration.",
  'organigramme-reserve-administration':
    "La place d'une commission dans l'organigramme se change à l'administration.",
  'commission-parente-requise': 'Choisissez la commission à laquelle rattacher cette sous-commission.',
  'commission-parente-invalide': 'Une sous-commission se rattache à une commission.',
  'commission-sans-parent': "Une commission et le COPIL ne se rattachent à personne.",
};

function refusalMessage(error: unknown, fallback: string): string {
  const message = (error as { error?: { message?: string } })?.error?.message ?? '';
  return REFUSALS[message] ?? fallback;
}

const blank = (): VolunteerTeamPayload => ({
  name: '',
  code: '',
  description: '',
  isActive: true,
  typeId: null,
  organizationKind: null,
  parentTeamId: null,
});

@Component({
  selector: 'app-volunteer-teams',
  standalone: true,
  imports: [RichTextComponent, MarkdownEditorComponent, SelectFieldComponent, ...SHARED_IMPORTS],
  templateUrl: './volunteer-teams.html',
  styleUrls: ['../../shared/crud.scss'],
  styles: `
    .membres {
      display: grid;
      gap: 0.5rem;
      margin-top: 1rem;
    }
    .membres h3 {
      margin: 0;
      font-size: 1rem;
    }
    .liste-membres {
      display: grid;
      gap: 0.35rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .liste-membres li {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .liste-membres .nom {
      flex: 1 1 auto;
    }
    .liste-membres .nom em {
      color: var(--appearance-muted, #6b6b6b);
      font-style: italic;
    }
    .liste-membres .role {
      max-width: 12rem;
    }
    .ajout {
      display: grid;
      gap: 0.5rem;
      margin-top: 0.5rem;
      padding-top: 0.75rem;
      border-top: 1px solid var(--line-soft, #e5e2e8);
    }
    .vide {
      margin: 0;
      color: var(--appearance-muted, #6b6b6b);
    }
  `,
})
export class VolunteerTeamsPage implements OnInit {
  protected readonly tableColumns: readonly DataTableColumn<VolunteerTeam>[] = [
    {
      key: 'name',
      label: 'Équipe',
      type: 'text',
      value: (team) => team.name,
      presentation: { type: 'icon', icon: () => '@tui.users' },
      size: 'large',
    },
    {
      key: 'code',
      label: 'Code',
      type: 'list',
      value: (team) => team.code,
      presentation: { type: 'chip', autoColor: true, icon: () => '@tui.hash' },
      size: 'xsmall',
    },
    {
      key: 'commission',
      label: 'Commission',
      type: 'list',
      value: (team) => this.commissionLabel(team.id),
      presentation: { type: 'chip', autoColor: true, icon: () => '@tui.building' },
      size: 'medium',
    },
    {
      key: 'isActive',
      label: 'Actif',
      type: 'list',
      value: (team) => team.isActive,
      presentation: { type: 'boolean' },
      size: 'xsmall',
    },
    {
      key: 'description',
      label: 'Description',
      type: 'text',
      value: (team) => team.description || '—',
      hidden: true,
      presentation: { type: 'icon', icon: () => '@tui.note' },
      size: 'xlarge',
    },
    {
      key: 'createdAt',
      label: 'Créé le',
      type: 'date',
      value: (team) => formatDateTime(team.createdAt),
      filterValue: (team) => team.createdAt,
      hidden: true,
      presentation: { type: 'date' },
      size: 'large',
    },
    {
      key: 'updatedAt',
      label: 'Modifié le',
      type: 'date',
      value: (team) => formatDateTime(team.updatedAt),
      filterValue: (team) => team.updatedAt,
      hidden: true,
      presentation: { type: 'date' },
      size: 'large',
    },
  ];

  private readonly api = inject(VolunteerTeamsApiService);
  private readonly membershipsApi = inject(VolunteerTeamMembershipsApiService);
  private readonly volunteersApi = inject(VolunteersApiService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  protected readonly myAccess = inject(MyAccessService);

  items = signal<VolunteerTeam[]>([]);
  /** Commission ou sous-commission de chaque équipe, lue dans l'organigramme. */
  commissions = signal<Map<number, string>>(new Map());
  /** Organigramme complet, pour nommer la place d'un nœud et ses parents possibles. */
  organization = signal<readonly VolunteerTeamOrganizationEntry[]>([]);
  query = signal('');
  loading = signal(true);
  opened = signal(false);
  mode = signal<'detail' | 'create' | 'edit'>('detail');
  selected = signal<VolunteerTeam | null>(null);
  model = signal<VolunteerTeamPayload>(blank());
  formError = signal('');

  /** Personnes rattachées au nœud ouvert, lues à part (le serveur les borne à ses commissions). */
  members = signal<readonly VolunteerTeamMember[]>([]);
  membersError = signal('');
  memberQuery = signal('');
  volunteers = signal<readonly Volunteer[]>([]);
  newMemberId = signal<number | null>(null);
  newMemberRole = signal<'Membre' | 'Responsable'>('Membre');

  /** Listes deroulantes Taiga UI : aucun select natif dans cet ecran. */
  readonly roleOptions: readonly SelectOption<string>[] = [
    { value: 'Membre', label: 'Membre' },
    { value: 'Responsable', label: 'Responsable' },
  ];
  readonly kindOptions: readonly SelectOption<VolunteerTeamKind | 'HORS'>[] = [
    { value: 'HORS', label: 'Hors organigramme' },
    ...(Object.keys(KIND_LABELS) as VolunteerTeamKind[]).map((kind) => ({
      value: kind,
      label: KIND_LABELS[kind],
    })),
  ];
  /** Roles d'une personne : la valeur en place reste visible meme si elle sort du vocabulaire connu. */
  roleOptionsFor(member: VolunteerTeamMember): readonly SelectOption<string>[] {
    const current = member.role ?? 'Membre';
    return this.roleOptions.some((option) => option.value === current)
      ? this.roleOptions
      : [{ value: current, label: current }, ...this.roleOptions];
  }
  /** Personnes proposees a l'ajout, dans la liste Taiga. */
  readonly candidateOptions = computed<readonly SelectOption<number>[]>(() =>
    this.candidates().map((volunteer) => ({
      value: volunteer.id,
      label: `${volunteer.lastName} ${volunteer.firstName}`,
    })),
  );
  /** Commissions et sous-commissions de rattachement possibles. */
  readonly parentSelectOptions = computed<readonly SelectOption<number>[]>(() =>
    this.parentOptions().map((option) => ({ value: option.id, label: option.name })),
  );

  setDescription(value: string): void {
    this.model.update((m) => ({ ...m, description: value }));
  }
  teamForm = form(this.model, (p) => {
    required(p.name);
    required(p.code);
  });

  /** Ajouter ou supprimer une commission : réservé à l'administration. */
  readonly canManage = computed(() => this.myAccess.can('OPERATIONAL_TEAMS', 'MANAGE'));
  /** Modifier la fiche et les personnes de ses commissions : coordination et responsables. */
  readonly canEdit = computed(() => this.myAccess.can('OPERATIONAL_TEAMS', 'EDIT'));

  filtered = computed(() => {
    const q = this.query().toLowerCase();
    return this.items().filter((team) =>
      `${team.name} ${team.code} ${team.description ?? ''}`.toLowerCase().includes(q),
    );
  });

  /** Parents possibles du nœud en cours : une sous-commission tient à une commission. */
  parentOptions = computed(() => {
    const kind = this.model().organizationKind;
    const editing = this.selected()?.id ?? null;
    const accepted: VolunteerTeamKind[] =
      kind === 'SUB_COMMISSION' ? ['COMMISSION'] : kind === 'TEAM' ? ['COMMISSION', 'SUB_COMMISSION'] : [];
    return this.organization()
      .filter(
        (entry) =>
          entry.organizationKind !== null && accepted.includes(entry.organizationKind) && entry.id !== editing,
      )
      .sort((left, right) => left.name.localeCompare(right.name, 'fr'));
  });

  needsParent = computed(() => {
    const kind = this.model().organizationKind;
    return kind === 'SUB_COMMISSION' || kind === 'TEAM';
  });

  /** Bénévoles proposés à l'ajout : hors déjà membres, filtrés par la recherche. */
  candidates = computed(() => {
    const q = this.memberQuery().trim().toLowerCase();
    const taken = new Set(this.members().map((member) => member.volunteerId));
    return this.volunteers()
      .filter((volunteer) => !taken.has(volunteer.id))
      .filter((volunteer) =>
        q ? `${volunteer.firstName} ${volunteer.lastName} ${volunteer.email ?? ''}`.toLowerCase().includes(q) : true,
      )
      .slice(0, 25);
  });

  ngOnInit(): void {
    this.myAccess.load();
    this.api
      .list()
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe((items) => this.items.set(items));
    this.loadOrganization();
  }

  private loadOrganization(): void {
    this.api.organization().subscribe((entries) => {
      this.organization.set(entries);
      this.commissions.set(
        new Map(
          entries
            .filter((entry) => entry.commission !== null)
            .map((entry) => [entry.id, entry.commission?.name ?? '']),
        ),
      );
    });
  }

  /** Libellé de la commission d'une équipe, ou « Hors organigramme ». */
  commissionLabel(teamId: number | null | undefined): string {
    if (teamId === null || teamId === undefined) return '—';
    return this.commissions().get(teamId) ?? 'Hors organigramme';
  }

  /** Place du nœud dans l'organigramme, avec sa commission de rattachement. */
  organigrammeLabel(team: VolunteerTeam | null | undefined): string {
    if (!team) return '—';
    const kind = team.organizationKind ? KIND_LABELS[team.organizationKind] : 'Hors organigramme';
    const parent =
      team.parentTeamId === null || team.parentTeamId === undefined
        ? null
        : (this.organization().find((entry) => entry.id === team.parentTeamId)?.name ?? null);
    return parent ? `${kind} · ${parent}` : kind;
  }

  open(team: VolunteerTeam): void {
    this.selected.set(team);
    this.mode.set('detail');
    this.formError.set('');
    this.opened.set(true);
    this.loadMembers(team.id);
  }

  create(): void {
    this.model.set(blank());
    this.selected.set(null);
    this.formError.set('');
    this.mode.set('create');
    this.opened.set(true);
  }

  edit(): void {
    const team = this.requireSelectedTeam();
    this.model.set({
      name: team.name,
      code: team.code,
      description: team.description ?? '',
      isActive: team.isActive,
      typeId: team.typeId ?? null,
      organizationKind: team.organizationKind ?? null,
      parentTeamId: team.parentTeamId ?? null,
    });
    this.formError.set('');
    this.mode.set('edit');
  }

  setKind(value: string | null): void {
    // Changer de place remet le parent a zero : une commission n'en porte pas.
    this.model.update((m) => ({
      ...m,
      organizationKind: !value || value === 'HORS' ? null : (value as VolunteerTeamKind),
      parentTeamId: null,
    }));
  }

  /** Role choisi pour la personne a ajouter : seules les deux valeurs connues sont retenues. */
  setNewMemberRole(value: string | null): void {
    if (value === 'Membre' || value === 'Responsable') this.newMemberRole.set(value);
  }

  setParent(value: number | null): void {
    this.model.update((m) => ({ ...m, parentTeamId: value || null }));
  }

  save(): void {
    submit(this.teamForm, async () => {
      const request =
        this.mode() === 'create'
          ? this.api.create(this.model())
          : this.api.update(this.requireSelectedTeam().id, this.model());

      request.subscribe({
        next: (team) => {
          this.items.update((items) =>
            this.mode() === 'create'
              ? [...items, team]
              : items.map((item) => (item.id === team.id ? team : item)),
          );
          this.loadOrganization();
          this.open(team);
        },
        error: (error) => this.formError.set(refusalMessage(error, "L'enregistrement a échoué.")),
      });
    });
  }

  remove(): void {
    const team = this.requireSelectedTeam();

    this.confirmDialog.askDelete(team.name).subscribe((ok) => {
      if (!ok) return;
      this.api.delete(team.id).subscribe({
        next: () => {
          this.items.update((items) => items.filter((item) => item.id !== team.id));
          this.loadOrganization();
          this.opened.set(false);
        },
        error: (error) =>
          this.formError.set(refusalMessage(error, 'La suppression a échoué.')),
      });
    });
  }

  private loadMembers(teamId: number): void {
    this.membersError.set('');
    this.members.set([]);
    this.api.members(teamId).subscribe({
      next: (members) => this.members.set(members),
      error: () => this.membersError.set('Les personnes rattachées ne sont pas lisibles.'),
    });
  }

  private loadVolunteers(): void {
    if (this.volunteers().length) return;
    this.volunteersApi.listFiltered().subscribe((volunteers) => this.volunteers.set(volunteers));
  }

  protected openMemberPicker(): void {
    this.loadVolunteers();
  }

  addMember(): void {
    const team = this.selected();
    const volunteerId = this.newMemberId();
    if (!team || !volunteerId) return;
    this.membersError.set('');
    this.membershipsApi
      .create(volunteerId, {
        volunteerTeamId: team.id,
        startAt: null,
        endAt: null,
        role: this.newMemberRole(),
      })
      .subscribe({
        next: () => {
          this.newMemberId.set(null);
          this.memberQuery.set('');
          this.loadMembers(team.id);
        },
        error: (error) =>
          this.membersError.set(refusalMessage(error, "L'ajout a échoué.")),
      });
  }

  setMemberRole(member: VolunteerTeamMember, role: string): void {
    const team = this.selected();
    if (!team || !role) return;
    this.membershipsApi.update(member.volunteerId, member.membershipId, { role }).subscribe({
      next: () => this.loadMembers(team.id),
      error: (error) =>
        this.membersError.set(refusalMessage(error, 'Le rôle n’a pas pu être changé.')),
    });
  }

  removeMember(member: VolunteerTeamMember): void {
    const team = this.selected();
    if (!team) return;
    this.confirmDialog.askDelete(member.name).subscribe((ok) => {
      if (!ok) return;
      this.membershipsApi.delete(member.volunteerId, member.membershipId).subscribe({
        next: () => this.loadMembers(team.id),
        error: (error) =>
          this.membersError.set(refusalMessage(error, 'Le retrait a échoué.')),
      });
    });
  }

  private requireSelectedTeam(): VolunteerTeam {
    const team = this.selected();

    if (!team) {
      throw new Error('No volunteer team selected');
    }

    return team;
  }
}
