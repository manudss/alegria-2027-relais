import { readFileSync } from 'node:fs';
import { STATUS_PAGE_URL } from '@mej-allegria/shared';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('lien « Statut » du pied de page de l’intranet', () => {
  const footer = read('./shared/status-footer.component.ts');

  it('garde l’adresse unique partagée par les trois applis', () => {
    expect(STATUS_PAGE_URL).toBe('https://status.alegria2027.fr/');
    expect(footer).toContain('STATUS_PAGE_URL');
    expect(footer).toContain('rel="noopener noreferrer"');
  });

  it('affiche la version servie, le contact et la signature', () => {
    expect(footer).toContain("'/api/version'");
    expect(footer).toContain('releaseLabel');
    expect(footer).toContain('bienvenue@alegria2027.fr');
    expect(footer).toContain('made by Manu');
  });

  it('rend la version cliquable vers la page qui la detaille', () => {
    expect(footer).toContain('routerLink="/version"');
    expect(footer).toContain('RouterLink');
  });

  it('est posé sur les pages de la coque, sur la connexion et sur la version servie', () => {
    expect(read('./layout.html')).toContain('<app-status-footer />');
    expect(read('./features/auth/login.html')).toContain('<app-status-footer />');
    expect(read('./features/version/version.page.ts')).toContain('<app-status-footer />');
    for (const file of ['./layout.ts', './features/auth/login.ts', './features/version/version.page.ts']) {
      expect(read(file)).toContain('StatusFooterComponent');
    }
  });

  it('reste discret et lisible au clavier', () => {
    expect(footer).toMatch(/\.status-footer\s*\{[^}]*text-align: center/);
    expect(footer).toMatch(/\.status-footer a:focus-visible/);
  });
});
