import { readFileSync } from 'node:fs';
import { STATUS_PAGE_URL } from '@mej-allegria/shared';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('lien « Statut » du pied de page de l’appli Jour J', () => {
  it('est présent dans la coque connectée et dans la coque publique', () => {
    for (const shell of [
      './shared/shell/shell.component.html',
      './features/public/public-shell/public-shell.component.html',
    ]) {
      const html = read(shell);
      expect(html).toContain('class="shell-footer"');
      expect(html).toContain('[href]="statusUrl"');
    }
  });

  it('garde l’adresse unique partagée par les trois applis', () => {
    expect(STATUS_PAGE_URL).toBe('https://status.alegria2027.fr/');
    expect(read('./shared/shell/shell.component.ts')).toContain('STATUS_PAGE_URL');
    expect(read('./features/public/public-shell/public-shell.component.ts')).toContain(
      'STATUS_PAGE_URL',
    );
  });
});
