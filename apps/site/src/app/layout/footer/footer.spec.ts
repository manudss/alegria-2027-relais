import { readFileSync } from 'node:fs';
import { STATUS_PAGE_URL } from '@mej-allegria/shared';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('pied de page du site public', () => {
  const html = read('./footer.html');

  it('porte le lien « Statut » vers l’état des services', () => {
    expect(html).toContain('[href]="statusUrl"');
    expect(html).toContain('Statut des services');
    expect(STATUS_PAGE_URL).toBe('https://status.alegria2027.fr/');
    expect(read('./footer.ts')).toContain('STATUS_PAGE_URL');
  });

  it('ouvre le lien dans un nouvel onglet, annoncé', () => {
    expect(html).toMatch(/\[href\]="statusUrl"[\s\S]*?target="_blank"[\s\S]*?rel="noopener"/);
    expect(html).toContain('(ouvre un nouvel onglet)');
  });
});
