import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ledgerDigest, migrationEntries, planFrom } from './ovh-additive-plan.mjs';

const sha = 'a'.repeat(40);
const ledger = [
  { name: 'InitSchema1793700000000', timestamp: '1793700000000' },
  { name: 'GrantAppRoleAllTables1793800000000', timestamp: '1793800000000' },
];
const entries = [
  ...ledger,
  { name: 'FirstAccessAndMailTemplates1793900000000', timestamp: '1793900000000' },
];

test('le plan ne retient que les migrations posterieures et inconnues', () => {
  const plan = planFrom(ledger, entries, sha);
  assert.deepEqual(plan.migrations, [
    { name: 'FirstAccessAndMailTemplates1793900000000', timestamp: '1793900000000' },
  ]);
  assert.equal(plan.ledgerBefore, ledgerDigest(ledger));
  assert.equal(plan.ledgerAfter, ledgerDigest([...ledger, ...plan.migrations]));
});

test('sans migration en attente, les deux empreintes sont egales', () => {
  const plan = planFrom(ledger, ledger, sha);
  assert.deepEqual(plan.migrations, []);
  assert.equal(plan.ledgerAfter, plan.ledgerBefore);
});

test('une source qui n est pas un sha de commit est refusee', () => {
  assert.throws(() => planFrom(ledger, entries, 'abc'));
  assert.throws(() => planFrom(ledger, entries, ''));
});

test('un registre vide est refuse : ce n est pas une base de production', () => {
  assert.throws(() => planFrom([], entries, sha));
});

test('les migrations du dossier portent le nom que TypeORM inscrit', () => {
  const found = migrationEntries();
  assert.ok(found.length > 0);
  for (const entry of found) {
    assert.match(entry.name, /^[A-Za-z][A-Za-z0-9]*[0-9]{13}$/);
    assert.ok(entry.name.endsWith(entry.timestamp));
  }
  const ordered = found.map((entry) => Number(entry.timestamp));
  assert.deepEqual(ordered, [...ordered].sort((left, right) => left - right));
});
