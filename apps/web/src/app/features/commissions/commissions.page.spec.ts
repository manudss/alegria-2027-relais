import { describe, expect, it } from 'vitest';
import type { MailingListDirectory } from '../../models/models';
import { directoryEntries } from './commissions.page';

const directory: MailingListDirectory = {
  ready: true,
  domain: 'test.liste.alegria.example',
  nodes: [
    {
      teamId: 10,
      name: 'COPIL',
      kind: 'COPIL',
      parentTeamId: null,
      responsables: ['Camille Martin'],
      members: ['Alex Durand'],
      lists: [
        { role: 'team', address: 'test-copil@test.liste.alegria.example', enabled: true },
        { role: 'broadcast', address: 'test-tous-benevoles@test.liste.alegria.example', enabled: true },
      ],
    },
    {
      teamId: 11,
      name: 'Logistique',
      kind: 'COMMISSION',
      parentTeamId: 10,
      responsables: [],
      members: [],
      lists: [
        { role: 'team', address: 'test-logistique@test.liste.alegria.example', enabled: true },
        { role: 'broadcast', address: 'test-tous-logistique@test.liste.alegria.example', enabled: false },
      ],
    },
  ],
};

describe('Annuaire des commissions', () => {
  it('affiche les deux listes par noeud avec les adresses de recette', () => {
    const [copil, logistique] = directoryEntries(directory);
    expect(copil.organizationKind).toBe('COPIL');
    expect(copil.lists).toEqual([
      {
        kind: 'other',
        label: "Discussion de l'équipe",
        state: 'active',
        postingAddress: 'test-copil@test.liste.alegria.example',
        postingRule: "Tout le monde peut écrire, y compris depuis l'extérieur, sans modération.",
      },
      {
        kind: 'other',
        label: 'Tous les bénévoles',
        state: 'active',
        postingAddress: 'test-tous-benevoles@test.liste.alegria.example',
        postingRule: 'Seuls les responsables écrivent.',
      },
    ]);
    expect(logistique.parentTeamId).toBe(10);
    expect(logistique.lists[1]).toEqual({
      kind: 'other',
      label: 'Responsables, vers le nœud et le dessous',
      state: 'inactive',
    });
  });

  it('publie les responsables et les membres du noeud, et rien du Jour J', () => {
    const [copil] = directoryEntries(directory);
    expect(copil.preparation).toEqual([{ name: 'Camille Martin', alsoInParent: false }]);
    expect(copil.members).toEqual(['Alex Durand']);
    for (const entry of directoryEntries(directory)) {
      expect(entry.dayOfPeople).toBeNull();
      expect(entry.dayOfUnassignedCount).toBeNull();
    }
  });
});
