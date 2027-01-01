import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MailingListsService } from './mailing-lists.service';

/**
 * Annuaire des commissions : il montre l'arbre entier, y compris un noeud qui n'a pas encore
 * de liste. C'est le cas d'une sous-commission creee a la main : elle existe, elle porte ses
 * personnes, et elle n'apparait que si l'annuaire ne la filtre pas.
 */
/** Espace d'adresses de recette : les listes geres portent le prefixe `test-`. */
beforeAll(() => {
  vi.stubEnv('ALEGRIA_MAILMAN_MODE', 'lab');
  vi.stubEnv('ALEGRIA_MAILMAN_LIST_DOMAIN', 'lists.alegria2027.fr');
});
afterAll(() => vi.unstubAllEnvs());

const makeService = () => {
  const teams = [
    { id: 11, name: 'Logistique', code: 'LOG', organizationKind: 'COMMISSION', parentTeamId: null, isActive: true },
    { id: 12, name: 'Logistique - Transport', code: 'LOG-TR', organizationKind: 'SUB_COMMISSION', parentTeamId: 11, isActive: true },
    { id: 13, name: 'Equipe Jour J', code: 'JJ', organizationKind: 'TEAM', parentTeamId: 12, isActive: true },
  ];
  const configs = [
    {
      id: 1,
      teamId: 11,
      localPart: 'test-logistique',
      policy: 'open',
      audience: 'members',
      managerTeamId: 11,
      includeManagersInAudience: true,
      weeklyDigestEnabled: false,
      enabled: true,
    },
  ];
  const people = [
    { teamId: 12, name: 'Camille Durand', role: 'responsable' },
    { teamId: 12, name: 'Sam Martin', role: 'membre' },
  ];
  const query = vi.fn((sql: string) => {
    if (sql.includes('FROM public.volunteer_teams')) return Promise.resolve(teams);
    if (sql.includes('FROM public.mailing_lists')) return Promise.resolve(configs);
    if (sql.includes('FROM public.volunteer_team_memberships')) return Promise.resolve(people);
    return Promise.resolve([]);
  });
  return new MailingListsService({ query } as never);
};

describe('annuaire des commissions', () => {
  it('montre une sous-commission sans liste, avec ses personnes', async () => {
    const directory = await makeService().directory();
    const ids = directory.nodes.map((node) => node.teamId);
    expect(ids).toContain(11);
    expect(ids).toContain(12);

    const sousCommission = directory.nodes.find((node) => node.teamId === 12);
    expect(sousCommission).toMatchObject({
      name: 'Logistique - Transport',
      kind: 'SUB_COMMISSION',
      parentTeamId: 11,
      lists: [],
      responsables: ['Camille Durand'],
      members: ['Sam Martin'],
    });
  });

  it('laisse hors de l arbre les equipes du jour J', async () => {
    const directory = await makeService().directory();
    expect(directory.nodes.map((node) => node.teamId)).not.toContain(13);
  });
});
