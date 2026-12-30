import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The production operations harness used to live inside preproduction-deploy.yml, a path
// that main also owns. Aligning prod on main's tree silently replaced it and took the
// `deploy` operation away. It now has its own file, identical on both branches, and this
// test fails the moment it disappears or loses an operation.
const OPS = '.github/workflows/vps-production-operations.yml';
const PREPROD = '.github/workflows/preproduction-deploy.yml';
const f = (path) => readFileSync(path, 'utf8');

test('the production operations harness has its own file, dispatch only', () => {
  const w = f(OPS);
  assert.match(w, /^name: "Alegria : operer la production"$/m);
  assert.match(w, /^on:\n  workflow_dispatch:\n/m);
  assert.doesNotMatch(w, /^  (push|workflow_run|pull_request|pull_request_target):/m);
});

test('every production operation is offered and deploy still chains prepare, validate then activate', () => {
  const w = f(OPS);
  assert.match(w, /options: \[status, probe, prepare, validate, activate, deploy, rollback\]/);
  assert.match(w, /if: inputs\.operation == 'deploy'[\s\S]*send-chain\.sh/);
  assert.match(w, /if: inputs\.operation != 'deploy'[\s\S]*send-request\.sh/);
  assert.match(w, /bash deploy\/production\/release-cycle\/resolve-inputs\.sh/);
  assert.match(w, /bash deploy\/production\/release-cycle\/verify-request\.sh/);
});

test('no production operation can run outside prod or outside the guarded environment', () => {
  const w = f(OPS);
  assert.match(w, /github\.repository == 'manudss\/intranet-allegria-2027'/);
  assert.match(w, /github\.ref == 'refs\/heads\/prod'/);
  assert.match(w, /environment: alegria-vps-production/);
});

test('the preproduction workflow keeps only its own inputs', () => {
  const p = f(PREPROD);
  assert.doesNotMatch(p, /^      operation:$/m);
  assert.match(p, /^      published_run_id:$/m);
  assert.match(p, /workflow_run\.event == 'push'/);
});

test('the production form stays frozen: same file, same name, same inputs', () => {
  // Standing instruction from Emmanuel (30 December 2026): the prod form is a separate,
  // prod-only form that must not change (name, fields, path) without his explicit OK.
  const w = f(OPS);
  assert.match(w, /^name: "Alegria : operer la production"$/m);
  for (const input of ['operation', 'migration_policy', 'publication_run', 'expected_active', 'migration_evidence']) {
    assert.match(w, new RegExp(`^      ${input}:$`, 'm'));
  }
});

test('the preproduction workflow is named for preproduction only', () => {
  assert.match(f(PREPROD), /^name: "Alegria : déployer la préproduction"$/m);
});
