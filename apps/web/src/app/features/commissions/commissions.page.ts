import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type {
  MailingListDirectory,
  MailingListDirectoryEntry,
  VolunteerOrganizationEntry,
  VolunteerOrganizationList,
} from '../../models/models';
import { MailingListsApiService } from '../../services/api.services';
import { VolunteerOrganizationComponent } from '../volunteer-organization/volunteer-organization';

type NodeKind = 'COPIL' | 'COMMISSION' | 'SUB_COMMISSION';

function listLabel(kind: NodeKind, role: 'team' | 'broadcast'): string {
  if (role === 'team') return "Discussion de l'équipe";
  return kind === 'COPIL' ? 'Tous les bénévoles' : 'Responsables, vers le nœud et le dessous';
}

function postingRule(role: 'team' | 'broadcast'): string {
  return role === 'team'
    ? "Tout le monde peut écrire, y compris depuis l'extérieur, sans modération."
    : 'Seuls les responsables écrivent.';
}

function listEntry(kind: NodeKind, list: MailingListDirectoryEntry): VolunteerOrganizationList {
  const label = listLabel(kind, list.role);
  // Une liste fermée n'est pas encore une adresse à laquelle écrire : elle reste masquée.
  if (!list.address || !list.enabled) return { kind: 'other', label, state: 'inactive' };
  return {
    kind: 'other',
    label,
    state: 'active',
    postingAddress: list.address,
    postingRule: postingRule(list.role),
  };
}

/**
 * Traduit l'annuaire du serveur en entrées de la page. Les noms restent sur la fiche de
 * l'équipe : cette page publique dans l'intranet ne porte que des adresses de listes.
 */
export function directoryEntries(
  directory: MailingListDirectory,
): VolunteerOrganizationEntry[] {
  return directory.nodes.map((node) => ({
    id: node.teamId,
    parentTeamId: node.parentTeamId,
    organizationKind: node.kind,
    name: node.name,
    description: null,
    usefulInfo: null,
    // Les responsables passent par la carte « Préparation », les autres membres par la leur.
    preparation: node.responsables.map((name) => ({ name, alsoInParent: false })),
    dayOfPeople: null,
    dayOfUnassignedCount: null,
    lists: node.lists.map((list) => listEntry(node.kind, list)),
    members: node.members,
  }));
}

/**
 * Annuaire des commissions pour les bénévoles connectés : l'arbre du COPIL aux sous-commissions,
 * avec pour chaque nœud ses deux listes (discussion de l'équipe et diffusion) et l'adresse à
 * laquelle écrire. Les effectifs et les noms de personnes ne sont pas publiés ici.
 */
@Component({
  selector: 'app-commissions-page',
  standalone: true,
  imports: [VolunteerOrganizationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-volunteer-organization [entries]="entries()" [loading]="loading()" [error]="error()" />
  `,
})
export class CommissionsPage {
  private readonly api = inject(MailingListsApiService);

  protected readonly entries = signal<readonly VolunteerOrganizationEntry[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal(false);

  constructor() {
    void this.reload();
  }

  private async reload() {
    try {
      this.entries.set(directoryEntries(await firstValueFrom(this.api.directory())));
    } catch {
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}
