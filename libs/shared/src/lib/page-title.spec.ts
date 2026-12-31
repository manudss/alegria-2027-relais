import { describe, expect, it } from 'vitest';
import { formatPageTitle, isTestHost } from './page-title';

describe('titre d onglet des trois applis', () => {
  it('suit un seul motif : page, Alegria 2027, appli', () => {
    expect(formatPageTitle('Utilisateurs', 'Intranet', 'intranet.alegria2027.fr')).toBe(
      'Utilisateurs · Alegria 2027 · Intranet',
    );
    expect(formatPageTitle('Programme', 'Site', 'site.alegria2027.fr')).toBe(
      'Programme · Alegria 2027 · Site',
    );
    expect(formatPageTitle('Scanner', 'Mobile', 'm.alegria2027.fr')).toBe(
      'Scanner · Alegria 2027 · Mobile',
    );
  });

  it('ajoute « (test) » sur les hotes de preproduction, et seulement la', () => {
    expect(isTestHost('test-intranet.alegria2027.fr')).toBe(true);
    expect(isTestHost('test-site.alegria2027.fr')).toBe(true);
    expect(isTestHost('test-m.alegria2027.fr')).toBe(true);
    expect(isTestHost('intranet.alegria2027.fr')).toBe(false);
    expect(formatPageTitle('Connexion', 'Intranet', 'test-intranet.alegria2027.fr')).toBe(
      'Connexion · Alegria 2027 · Intranet (test)',
    );
  });
});
