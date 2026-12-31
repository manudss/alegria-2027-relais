import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReleaseMessage } from './notify-slack-release.mjs';

const base = {
  sha: '46c8ae5216274c8db262bc5a3a84d15e847965ce',
  slot: 'b',
  number: '312',
  outcome: 'reussie',
  runUrl: 'https://github.com/manudss/intranet-allegria-2027/actions/runs/1',
  at: new Date('2026-12-31T09:30:00Z'),
};

test('ecrit la version courte, le sha complet, le slot, la date et le lien du run', () => {
  const message = buildReleaseMessage(base);
  assert.match(message, /Mise a jour production : reussie/);
  assert.match(message, /Version 312 · 46c8ae52 \(46c8ae5216274c8db262bc5a3a84d15e847965ce\) - slot b/);
  assert.match(message, /2026-12-31T09:30:00Z/);
  assert.match(message, /actions\/runs\/1/);
});

test('sans numero ni slot, la trace reste juste plutot que trouee', () => {
  const message = buildReleaseMessage({ ...base, number: undefined, slot: undefined });
  assert.match(message, /Version 46c8ae52 \(46c8ae5216274c8db262bc5a3a84d15e847965ce\)$/m);
  assert.doesNotMatch(message, /slot/);
});

test('refuse un message incomplet plutot que de poster une trace trouee', () => {
  for (const field of ['sha', 'outcome', 'runUrl']) {
    assert.throws(() => buildReleaseMessage({ ...base, [field]: '' }), new RegExp(field));
  }
});
