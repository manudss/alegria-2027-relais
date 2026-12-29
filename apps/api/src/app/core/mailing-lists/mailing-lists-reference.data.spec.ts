import { describe, expect, it } from 'vitest';
import { REFERENCE_MAILING_LISTS } from '../../../database/mailing-lists-reference.data';
import { buildManagedListAddress } from './mailing-list-domain';
import { managedListAddress } from './mailing-list-plan';

describe('Listes de diffusion de référence', () => {
  it('donne deux listes à chaque commission, chaque sous-commission et au COPIL', () => {
    const kinds = REFERENCE_MAILING_LISTS.map((list) => list.kind);
    expect(kinds.filter((kind) => kind === 'COPIL')).toHaveLength(2);
    expect(kinds.filter((kind) => kind === 'COMMISSION')).toHaveLength(14);
    expect(kinds.filter((kind) => kind === 'SUB_COMMISSION')).toHaveLength(22);
    expect(REFERENCE_MAILING_LISTS).toHaveLength(38);

    const byNode = new Map<string, string[]>();
    for (const list of REFERENCE_MAILING_LISTS) {
      byNode.set(list.teamCode, [...(byNode.get(list.teamCode) ?? []), list.role]);
    }
    expect(byNode.size).toBe(19);
    for (const [teamCode, roles] of byNode) {
      expect(roles.slice().sort(), teamCode).toEqual(['broadcast', 'team']);
    }
    expect(new Set(REFERENCE_MAILING_LISTS.map((list) => list.localPart)).size).toBe(38);
  });

  it('garde chaque alias dans l’espace géré et sous la limite de longueur', () => {
    for (const list of REFERENCE_MAILING_LISTS) {
      expect(list.localPart.length).toBeLessThanOrEqual(64);
      expect(managedListAddress(`${list.localPart}@listes.example`)).toBe(
        `${list.localPart}@listes.example`,
      );
    }
  });

  it('reste valide une fois prefixee par l instance de preprod', () => {
    // La preprod ajoute `alegria-preprod-recette-` devant chaque alias : les diffusions les plus
    // longues depassaient l ancien plafond de 48 caracteres et faisaient tomber tout l ecran.
    for (const list of REFERENCE_MAILING_LISTS) {
      const address = buildManagedListAddress(
        list.localPart,
        'preproduction',
        'test.liste.alegria2027.fr',
        'recette',
      );
      expect(address.endsWith('@test.liste.alegria2027.fr')).toBe(true);
      expect(address.split('@')[0].length).toBeLessThanOrEqual(64);
    }
  });

  it('sépare la discussion d’équipe de la diffusion vers le dessous', () => {
    for (const list of REFERENCE_MAILING_LISTS) {
      expect(list.managerTeamCode).toBe(list.teamCode);
      if (list.role === 'team') {
        expect(list.localPart).not.toMatch(/^alegria-tous-/);
        expect(list.policy).toBe('team-discussion');
        expect(list.audience).toBe('only-team');
      } else {
        expect(list.localPart).toBe(`alegria-tous-${list.localPart.slice('alegria-tous-'.length)}`);
        expect(list.localPart.startsWith('alegria-tous-')).toBe(true);
        if (list.kind === 'COPIL') {
          expect(list.policy).toBe('copil-broadcast');
          expect(list.audience).toBe('all-volunteers');
        } else {
          expect(list.policy).toBe('moderated-broadcast');
          expect(list.audience).toBe('team-and-descendants');
        }
      }
    }
  });
});
