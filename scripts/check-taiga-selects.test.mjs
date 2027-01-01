import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SELECTS_DEBT, nativeSelects, offenders } from './check-taiga-selects.mjs';

/**
 * Garde des listes deroulantes : aucun select natif dans apps/web.
 * Voir `.agents/skills/taiga-selects/SKILL.md`.
 */
test('aucun select natif hors de la dette listee', () => {
  const list = offenders();
  const unknown = list.filter((entry) => !SELECTS_DEBT.includes(entry.file));
  const detail = unknown
    .flatMap((entry) => entry.selects.map((select) => `  ${entry.file}:${select.line} → ${select.tag}`))
    .join('\n');
  assert.deepEqual(
    unknown.map((entry) => entry.file),
    [],
    `Select natif hors dette : utilisez app-select-field ou <select tuiSelect>. Voir .agents/skills/taiga-selects/SKILL.md.\n${detail}`,
  );
});

test('la dette ne contient aucune entree devenue inutile', () => {
  const list = offenders();
  const stale = SELECTS_DEBT.filter((file) => !list.some((entry) => entry.file === file));
  assert.deepEqual(stale, [], `Fichier(s) converti(s) mais encore dans SELECTS_DEBT : ${stale.join(', ')}`);
});

test('un select Taiga n est pas compte comme natif', () => {
  const file = join(tmpdir(), `garde-selects-${process.pid}.html`);
  writeFileSync(
    file,
    [
      '<tui-textfield tuiChevron>',
      '  <select tuiSelect [items]="roleOptions"></select>',
      '</tui-textfield>',
      '<!-- exemple historique : <select><option>Membre</option></select> -->',
      '<select name="reste-natif"><option>Membre</option></select>',
    ].join('\n'),
  );
  try {
    const counted = nativeSelects(file);
    assert.equal(counted.length, 1);
    assert.match(counted[0].tag, /reste-natif/);
  } finally {
    rmSync(file, { force: true });
  }
});
