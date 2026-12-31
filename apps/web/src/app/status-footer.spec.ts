import { readFileSync } from 'node:fs';
import { STATUS_PAGE_URL } from '@mej-allegria/shared';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('lien « Statut » du pied de page de l’intranet', () => {
  const layout = read('./layout.html');
  const styles = read('./layout.scss');

  it('est présent sur toutes les pages, après le contenu de la page', () => {
    expect(layout).toContain('class="allegria-footer"');
    expect(layout).toContain('[href]="statusUrl"');
    expect(layout.indexOf('class="allegria-footer"')).toBeGreaterThan(
      layout.indexOf('<router-outlet'),
    );
  });

  it('garde l’adresse unique partagée par les trois applis', () => {
    expect(STATUS_PAGE_URL).toBe('https://status.alegria2027.fr/');
    expect(read('./layout.ts')).toContain('STATUS_PAGE_URL');
  });

  it('reste discret et lisible au clavier', () => {
    expect(styles).toMatch(/\.allegria-footer\s*\{[^}]*text-align: center/);
    expect(styles).toMatch(/\.allegria-footer[\s\S]*a:focus-visible/);
  });
});
