/**
 * Campagne fonctionnelle des 38 listes de référence (deux par nœud), sur un vrai noyau Mailman.
 *
 * Le scénario passe par le code de production, pas par une réimplémentation : vraie
 * migration, vrai `MailingListsService`, vrai worker de synchronisation, vrai adaptateur
 * `MailmanCore`. Seuls le noyau (boucle locale, domaine `.example`), la base (PGlite en
 * mémoire) et les personnes (fictives, en `.example`) sont un banc.
 *
 * Ce qui est prouvé, dans l'ordre :
 *  1. les migrations créent les 38 listes du référentiel quand l'organigramme existe, sans doublon ;
 *  2. les 38 listes sont prêtes, avec l'audience attendue de chaque rôle (équipe ou diffusion) ;
 *  3. une synchronisation réelle crée les 38 listes dans le noyau, avec les bons membres,
 *     les gestionnaires en propriétaire et modérateur, et aucun mail de bienvenue ;
 *  4. un second passage ne change rien (idempotence) ;
 *  5. un gestionnaire sans adresse confirmée bloque sa seule liste, sans toucher au noyau ;
 *  6. « tout recréer » reconstruit les 38 listes après effacement du noyau ;
 *  7. une base neuve, migrée de zéro, converge vers les mêmes 38 listes.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { DataSource, QueryRunner } from 'typeorm';
import { MailingLists1792600000000 } from './database/migrations/1792600000000-MailingLists';
import { MailingListSyncHeartbeat1792900000000 } from './database/migrations/1792900000000-MailingListSyncHeartbeat';
import { MailingListsService } from './mailing-lists/mailing-lists.service';

const [endpoint, username, password, phase] = process.argv.slice(2);
/** `replay` : deuxieme processus, base neuve sur un noyau deja peuple (memoire propre). */
const replayOnly = phase === 'replay';
assert.ok(endpoint && username && password, 'usage: reference <endpoint> <user> <password>');

const DOMAIN = 'lists.alegria.example';
const MODE = 'lab';

process.env.ALEGRIA_MAILMAN_MODE = MODE;
process.env.ALEGRIA_MAILMAN_LIST_DOMAIN = DOMAIN;
process.env.ALEGRIA_MAILMAN_CORE_URL = endpoint;
process.env.ALEGRIA_MAILMAN_CORE_USER = username;
process.env.ALEGRIA_MAILMAN_CORE_PASSWORD = password;
process.env.ALEGRIA_MAILMAN_SYNC_ENABLED = 'true';
process.env.ALEGRIA_MAILMAN_WRITE_ENABLED = 'true';

type Kind = 'COPIL' | 'COMMISSION' | 'SUB_COMMISSION' | 'TEAM';

interface Node {
  id: number;
  code: string;
  name: string;
  kind: Kind;
  parent: number | null;
  /** Partie locale de l'alias, telle que le référentiel la fixe. Vide pour une equipe. */
  localPart: string;
}

/** Organigramme réel : 1 COPIL, 7 commissions, 11 sous-commissions. */
const NODES: readonly Node[] = [
  { id: 100, code: 'ORG_COPIL', name: 'COPIL', kind: 'COPIL', parent: null, localPart: 'alegria-copil' },
  { id: 101, code: 'ORG_ANIMATION', name: 'Animation', kind: 'COMMISSION', parent: 100, localPart: 'alegria-animation' },
  { id: 102, code: 'ORG_ANIMATION_SPI', name: 'Animation SPI', kind: 'COMMISSION', parent: 100, localPart: 'alegria-animation-spi' },
  { id: 103, code: 'ORG_COMMUNICATION', name: 'Communication', kind: 'COMMISSION', parent: 100, localPart: 'alegria-communication' },
  { id: 104, code: 'ORG_FINANCES', name: 'Finances', kind: 'COMMISSION', parent: 100, localPart: 'alegria-finances' },
  { id: 105, code: 'ORG_LIEN_EXTERNE', name: 'Lien externe', kind: 'COMMISSION', parent: 100, localPart: 'alegria-lien-externe' },
  { id: 106, code: 'ORG_LOGISTIQUE', name: 'Logistique', kind: 'COMMISSION', parent: 100, localPart: 'alegria-logistique' },
  { id: 107, code: 'ORG_MUSIQUE', name: 'Musique', kind: 'COMMISSION', parent: 100, localPart: 'alegria-musique' },
  { id: 108, code: 'ORG_COM_GRAPHISME', name: 'Communication graphisme', kind: 'SUB_COMMISSION', parent: 103, localPart: 'alegria-communication-graphisme' },
  { id: 109, code: 'ORG_COM_NUMERIQUE', name: 'Communication numerique', kind: 'SUB_COMMISSION', parent: 103, localPart: 'alegria-communication-numerique' },
  { id: 110, code: 'ORG_COM_PRESSE', name: 'Communication presse', kind: 'SUB_COMMISSION', parent: 103, localPart: 'alegria-communication-presse' },
  { id: 111, code: 'ORG_FIN_COMPTABILITE', name: 'Finances comptabilite', kind: 'SUB_COMMISSION', parent: 104, localPart: 'alegria-finances-comptabilite' },
  { id: 112, code: 'ORG_LOG_INSCRIPTIONS', name: 'Logistique inscriptions', kind: 'SUB_COMMISSION', parent: 106, localPart: 'alegria-logistique-inscriptions' },
  { id: 113, code: 'ORG_LOG_LOGEMENT', name: 'Logistique hebergement', kind: 'SUB_COMMISSION', parent: 106, localPart: 'alegria-logistique-hebergement' },
  { id: 114, code: 'ORG_LOG_MATERIEL', name: 'Logistique materiels', kind: 'SUB_COMMISSION', parent: 106, localPart: 'alegria-logistique-materiels' },
  { id: 115, code: 'ORG_LOG_REPAS', name: 'Logistique restauration', kind: 'SUB_COMMISSION', parent: 106, localPart: 'alegria-logistique-restauration' },
  { id: 116, code: 'ORG_LOG_SANTE', name: 'Logistique sante', kind: 'SUB_COMMISSION', parent: 106, localPart: 'alegria-logistique-sante' },
  { id: 117, code: 'ORG_LOG_SECURITE', name: 'Logistique securite', kind: 'SUB_COMMISSION', parent: 106, localPart: 'alegria-logistique-securite' },
  { id: 118, code: 'ORG_LOG_TRANSPORT', name: 'Logistique transport', kind: 'SUB_COMMISSION', parent: 106, localPart: 'alegria-logistique-transport' },
];

/** Equipes Jour J rattachees : elles n'ont pas de liste propre et n'en bloquent aucune. */
const TEAMS: readonly Node[] = [
  { id: 200, code: 'EQUIPE_CARS', name: 'Accueil des cars', kind: 'TEAM', parent: 118, localPart: '' },
  { id: 201, code: 'EQUIPE_SONO', name: 'Sono', kind: 'TEAM', parent: 107, localPart: '' },
];

const TREE: readonly Node[] = [...NODES, ...TEAMS];

interface Person {
  volunteerId: number;
  email: string | null;
  teamId: number;
  /** Responsable du nœud : propriétaire et modérateur de la liste. */
  manager: boolean;
}

/** Un responsable par nœud, quelques membres simples, trois bénévoles sans compte. */
const PEOPLE: readonly Person[] = [
  ...NODES.map((node, index) => ({
    volunteerId: 1000 + index,
    email: `resp-${node.localPart.slice('alegria-'.length)}@volunteer.example`,
    teamId: node.id,
    manager: true,
  })),
  { volunteerId: 2001, email: 'membre-logistique@volunteer.example', teamId: 106, manager: false },
  { volunteerId: 2002, email: 'membre-transport@volunteer.example', teamId: 118, manager: false },
  { volunteerId: 2003, email: 'membre-repas@volunteer.example', teamId: 115, manager: false },
  { volunteerId: 2004, email: 'membre-communication@volunteer.example', teamId: 103, manager: false },
  { volunteerId: 2005, email: 'membre-numerique@volunteer.example', teamId: 109, manager: false },
  { volunteerId: 3001, email: null, teamId: 200, manager: false },
  { volunteerId: 3002, email: null, teamId: 201, manager: false },
  { volunteerId: 3003, email: null, teamId: 200, manager: false },
];

function subtree(id: number): Set<number> {
  const ids = new Set<number>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const node of TREE) {
      if (node.parent !== null && ids.has(node.parent) && !ids.has(node.id)) {
        ids.add(node.id);
        grew = true;
      }
    }
  }
  return ids;
}

/**
 * Oracle indépendant : qui doit recevoir une liste, calculé depuis l'arbre seul.
 * - liste d'équipe : les membres directs du nœud ;
 * - liste de diffusion : le nœud et tout ce qui est rattaché dessous, ou tous les bénévoles
 *   pour le COPIL.
 */
function scopeOf(node: Node, role: ListRole): Set<number> {
  if (role === 'team') return new Set([node.id]);
  return node.kind === 'COPIL' ? new Set(TREE.map((n) => n.id)) : subtree(node.id);
}

function expectedMembers(node: Node, role: ListRole, people: readonly Person[] = PEOPLE): string[] {
  const scope = scopeOf(node, role);
  return people
    .filter((person) => person.email !== null && scope.has(person.teamId))
    .map((person) => person.email as string)
    .sort();
}

/** Benevoles de l'audience sans compte confirme : ecartes, jamais bloquants. */
function expectedExcluded(node: Node, role: ListRole): number {
  const scope = scopeOf(node, role);
  return PEOPLE.filter((person) => person.email === null && scope.has(person.teamId)).length;
}

/**
 * Les gestionnaires d'une liste sont les membres du noeud qui la porte : c'est la regle du
 * produit, et chacun doit avoir une adresse confirmee, sinon la liste est bloquee.
 */
function managerEmails(node: Node): string[] {
  const emails = PEOPLE.filter((person) => person.teamId === node.id && person.email !== null)
    .map((person) => person.email as string)
    .sort();
  assert.ok(emails.length, `no manager for ${node.code}`);
  return emails;
}

type ListRole = 'team' | 'broadcast';

/**
 * Convention d'Emmanuel : l'alias court est la liste d'equipe, `tous-` la diffusion. Le COPIL
 * fait exception : sa diffusion s'appelle `tous-benevoles`, elle arrose tous les benevoles.
 */
const BROADCAST_ALIAS: Readonly<Record<string, string>> = {
  'alegria-copil': 'alegria-tous-benevoles',
};
const aliasFor = (node: Node, role: ListRole) =>
  role === 'team'
    ? node.localPart
    : (BROADCAST_ALIAS[node.localPart] ?? node.localPart.replace('alegria-', 'alegria-tous-'));
const address = (node: Node, role: ListRole) => `${aliasFor(node, role)}@${DOMAIN}`;
const listId = (node: Node, role: ListRole) => `${aliasFor(node, role)}.${DOMAIN}`;
const ROLES: readonly ListRole[] = ['team', 'broadcast'];
/** Les 38 listes du referentiel : deux par noeud. */
const ALL_ADDRESSES = NODES.flatMap((node) => ROLES.map((role) => address(node, role))).sort();

const auth = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;

async function api(method: string, resource: string, form?: Record<string, string>) {
  const response = await fetch(new URL(resource, endpoint), {
    method,
    headers: {
      authorization: auth,
      accept: 'application/json',
      ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
    },
    ...(form ? { body: new URLSearchParams(form).toString() } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function coreLists(): Promise<string[]> {
  // Core 3.3.10 refuse `count` sans `page` (500) : les deux vont ensemble.
  const reply = await api('GET', 'lists?count=100&page=1');
  assert.equal(reply.status, 200, `lists: ${reply.status} ${JSON.stringify(reply.body).slice(0, 300)}`);
  return ((reply.body.entries ?? []) as { fqdn_listname: string }[])
    .map((entry) => entry.fqdn_listname)
    .sort();
}

async function roster(id: string, role: string): Promise<string[]> {
  const reply = await api('GET', `lists/${encodeURIComponent(id)}/roster/${role}`);
  assert.equal(reply.status, 200, `roster ${role} of ${id}: ${reply.status}`);
  const body = reply.body as { entries: { email: string }[]; total_size: number };
  assert.equal(body.entries.length, body.total_size, `partial roster ${role} of ${id}`);
  return body.entries.map((entry) => entry.email.toLowerCase()).sort();
}

async function listConfig(id: string): Promise<Record<string, unknown>> {
  const reply = await api('GET', `lists/${encodeURIComponent(id)}/config`);
  assert.equal(reply.status, 200, `config of ${id}: ${reply.status}`);
  return reply.body as Record<string, unknown>;
}

async function deleteAllLists(): Promise<void> {
  for (const fqdn of await coreLists()) {
    const reply = await api('DELETE', `lists/${encodeURIComponent(fqdn.replace('@', '.'))}`);
    assert.ok([200, 204].includes(reply.status), `delete ${fqdn}: ${reply.status}`);
  }
}

interface Bench {
  db: PGlite;
  service: MailingListsService;
}

function dataSourceFor(db: PGlite): DataSource {
  const query = async (statement: string, parameters: unknown[] = []) =>
    (await db.query(statement, parameters)).rows;
  return {
    query,
    transaction: async (run: (manager: { query: typeof query }) => Promise<unknown>) => {
      await db.exec('BEGIN');
      try {
        const value = await run({ query });
        await db.exec('COMMIT');
        return value;
      } catch (error) {
        await db.exec('ROLLBACK');
        throw error;
      }
    },
  } as unknown as DataSource;
}

/** Base de banc : schéma bénévole minimal, organigramme réel, puis la vraie migration. */
async function bench(options: { withOrganization?: boolean } = {}): Promise<Bench> {
  // Base sur disque dans un dossier temporaire : deux bases en memoire et un noyau ne tiennent
  // pas dans la memoire du banc.
  const db = new PGlite(mkdtempSync(join(tmpdir(), 'alegria-reference-db-')));
  await db.exec(`
    CREATE TABLE volunteer_teams(id int PRIMARY KEY, name text NOT NULL, code text NOT NULL,
      organization_kind text, parent_team_id int REFERENCES volunteer_teams(id), "isActive" bool NOT NULL);
    CREATE TABLE users(id int PRIMARY KEY, email text, "isActive" bool NOT NULL);
    CREATE TABLE volunteers(id int PRIMARY KEY, user_id int);
    CREATE TABLE volunteer_team_memberships(id int PRIMARY KEY, volunteer_id int,
      volunteer_team_id int, "startAt" date, "endAt" date);
  `);
  if (options.withOrganization !== false) {
    for (const node of TREE) {
      await db.query(
        `INSERT INTO volunteer_teams VALUES ($1,$2,$3,$4,$5,true)`,
        [node.id, node.name, node.code, node.kind, node.parent],
      );
    }
    for (const person of PEOPLE) {
      await db.query(`INSERT INTO users VALUES ($1,$2,true)`, [person.volunteerId, person.email]);
      await db.query(`INSERT INTO volunteers VALUES ($1,$1)`, [person.volunteerId]);
      await db.query(`INSERT INTO volunteer_team_memberships VALUES ($1,$2,$3,NULL,NULL)`, [
        person.volunteerId,
        person.volunteerId,
        person.teamId,
      ]);
    }
  }
  const runner = {
    query: async (statement: string, parameters: unknown[] = []) =>
      (await db.query(statement, parameters)).rows,
  } as unknown as QueryRunner;
  await new MailingLists1792600000000().up(runner);
  await new MailingListSyncHeartbeat1792900000000().up(runner);
  const service = new MailingListsService(dataSourceFor(db));
  return { db, service };
}

async function enableAll(service: MailingListsService): Promise<number> {
  const overview = await service.overview();
  let enabled = 0;
  for (const entry of overview.lists) {
    if (!entry.ready) continue;
    await service.setEnabled(entry.id, true);
    enabled += 1;
  }
  return enabled;
}

function report(label: string, detail: unknown = {}) {
  console.log(`${label} ${JSON.stringify(detail)}`);
}

async function run() {
  // Le noyau demarre sans aucun domaine declare : c'est l'etat d'une pile fraichement
  // installee, et c'est l'adaptateur qui doit le declarer avant d'ecrire.
  assert.equal((await api('GET', `domains/${DOMAIN}`)).status, 404, 'the core must start with no domain');

  // 1. Les migrations créent les 38 listes (deux par nœud), sans doublon.
  const first = await bench();
  const referenceRows = (
    await first.db.query<{ n: number }>('SELECT count(*)::int AS n FROM mailing_lists')
  ).rows[0].n;
  assert.equal(referenceRows, 38, 'the migrations must create the 38 reference lists');
  const referenceState = (
    await first.db.query<{ n: number }>('SELECT count(*)::int AS n FROM mailing_list_sync_state')
  ).rows[0].n;
  assert.equal(referenceState, 38, 'every reference list must get a sync state row');
  assert.deepEqual(await first.service.ensureReferenceLists(), { created: 0 });
  report('1. Migration', { listes: referenceRows, etats: referenceState, doublons: 0 });

  // 2. Les 38 listes sont prêtes, avec l'audience attendue de chaque rôle.
  const overview = await first.service.overview();
  assert.equal(overview.namespace.ready, true);
  assert.deepEqual(overview.totals, { configured: 38, enabled: 0, ready: 38, blocked: 0 });
  for (const node of NODES) {
    for (const role of ROLES) {
      const entry = overview.lists.find((candidate) => candidate.address === address(node, role));
      const label = `${node.code}/${role}`;
      assert.ok(entry, `missing list ${label}`);
      assert.equal(entry.role, role, `${label} role`);
      assert.equal(entry.ready, true, `${label} must be ready`);
      assert.equal(entry.recipients, expectedMembers(node, role).length, `${label} recipients`);
      assert.equal(entry.managers, managerEmails(node).length, `${label} managers`);
      const excluded = expectedExcluded(node, role);
      assert.equal(entry.excluded.length, excluded ? 1 : 0, `${label} exclusions`);
      if (excluded) {
        assert.deepEqual(entry.excluded, [{ reason: 'unverified-address', count: excluded }]);
      } else {
        assert.deepEqual(entry.excluded, []);
      }
    }
  }
  const copilBroadcast = overview.lists.find(
    (entry) => entry.address === address(NODES[0], 'broadcast'),
  );
  assert.deepEqual(copilBroadcast?.excluded, [{ reason: 'unverified-address', count: 3 }]);
  const copilTeam = overview.lists.find((entry) => entry.address === address(NODES[0], 'team'));
  assert.deepEqual(copilTeam?.excluded, []);
  report('2. Référentiel', { ...overview.totals });

  // 3. Synchronisation réelle : les 38 listes arrivent dans le noyau.
  assert.equal(await enableAll(first.service), 38);
  const request = await first.service.requestSync('sync');
  assert.equal(request.lists, 38);
  const pass = (await first.service.runSyncPass()) as Record<string, unknown>;
  assert.equal(pass.status, 'done');
  assert.equal(pass.reconciled, 38, JSON.stringify(pass));
  assert.equal(pass.failed, 0, JSON.stringify(pass));

  assert.deepEqual(
    await coreLists(),
    ALL_ADDRESSES,
    'the core must hold exactly the 38 reference lists',
  );
  for (const node of NODES) {
    for (const role of ROLES) {
      const id = listId(node, role);
      const label = `${node.code}/${role}`;
      const config = await listConfig(id);
      assert.equal(config.advertised, false, `${label} must stay unadvertised`);
      assert.equal(config.archive_policy, 'never', `${label} must not archive`);
      assert.equal(config.send_welcome_message, false, `${label} welcome message`);
      // Liste d'equipe : l'exterieur ecrit et le message part sans moderation.
      assert.equal(
        config.default_nonmember_action,
        role === 'team' ? 'accept' : 'discard',
        `${label} nonmember posting`,
      );
      assert.equal(
        config.default_member_action,
        role === 'team' ? 'defer' : node.kind === 'COPIL' ? 'reject' : 'hold',
        `${label} member posting`,
      );
      assert.deepEqual(await roster(id, 'member'), expectedMembers(node, role), `${label} members`);
      assert.deepEqual(await roster(id, 'owner'), managerEmails(node), `${label} owner`);
      assert.deepEqual(await roster(id, 'moderator'), managerEmails(node), `${label} moderator`);
    }
  }
  report('3. Synchronisation', { listes: 38, reconciled: pass.reconciled, failed: pass.failed });

  // 4. Second passage : rien ne change.
  await first.service.requestSync('sync');
  const second = (await first.service.runSyncPass()) as Record<string, unknown>;
  assert.equal(second.status, 'done');
  assert.equal(second.reconciled, 0, JSON.stringify(second));
  assert.equal(second.unchanged, 38, JSON.stringify(second));
  report('4. Idempotence', { unchanged: second.unchanged, reconciled: second.reconciled });

  // 5. Un gestionnaire sans adresse confirmée bloque sa seule liste, sans toucher au noyau.
  const musique = NODES.find((node) => node.code === 'ORG_MUSIQUE') as Node;
  const musiqueManager = PEOPLE.find((person) => person.manager && person.teamId === musique.id);
  assert.ok(musiqueManager);
  await first.db.query('UPDATE users SET "isActive" = false WHERE id = $1::int', [
    musiqueManager.volunteerId,
  ]);
  const blockedOverview = await first.service.overview();
  for (const role of ROLES) {
    const blockedEntry = blockedOverview.lists.find(
      (entry) => entry.address === address(musique, role),
    );
    assert.equal(blockedEntry?.ready, false, `musique/${role} must be blocked`);
    assert.deepEqual(blockedEntry?.blocked, [{ reason: 'unverified-manager', count: 1 }]);
  }
  await first.service.requestSync('sync');
  const blockedPass = (await first.service.runSyncPass()) as Record<string, unknown>;
  assert.equal(blockedPass.status, 'done');
  // Le responsable desactive sort aussi de l'audience de la diffusion du COPIL : cette liste
  // converge, les deux listes de musique sont bloquees, les 35 autres ne bougent pas.
  assert.equal(blockedPass.blocked, 2, JSON.stringify(blockedPass));
  assert.equal(blockedPass.reconciled, 1, JSON.stringify(blockedPass));
  assert.equal(blockedPass.unchanged, 35, JSON.stringify(blockedPass));
  for (const role of ROLES) {
    assert.ok(
      (await coreLists()).includes(address(musique, role)),
      'a blocked list is never deleted',
    );
  }
  report('5. Liste bloquee', { reason: 'unverified-manager', noyau_intact: true });

  // 6. Retour à la normale puis « tout recréer » depuis un noyau vidé.
  await first.db.query('UPDATE users SET "isActive" = true WHERE id = $1::int', [
    musiqueManager.volunteerId,
  ]);
  await first.service.requestSync('sync');
  const healed = (await first.service.runSyncPass()) as Record<string, unknown>;
  assert.equal(healed.blocked, 0, JSON.stringify(healed));
  assert.equal(healed.reconciled, 1, JSON.stringify(healed));
  assert.equal(healed.unchanged, 37, JSON.stringify(healed));

  await deleteAllLists();
  assert.deepEqual(await coreLists(), [], 'the core must be empty before the rebuild');
  await first.service.requestSync('recreate');
  const rebuilt = (await first.service.runSyncPass()) as Record<string, unknown>;
  assert.equal(rebuilt.status, 'done');
  assert.equal(rebuilt.reconciled, 38, JSON.stringify(rebuilt));
  assert.deepEqual(await coreLists(), ALL_ADDRESSES);
  for (const node of NODES) {
    for (const role of ROLES) {
      assert.deepEqual(
        await roster(listId(node, role), 'member'),
        expectedMembers(node, role),
        `${node.code}/${role} members after rebuild`,
      );
    }
  }
  report('6. Tout recreer', { reconciled: rebuilt.reconciled });

  // 7. Base neuve, migrée de zéro : la même cible converge sans rien réécrire.
  await first.db.close();
  report('7. Rejeu', { suite: 'second processus, memoire propre' });
  report('OK', { listes: 38, etapes: 6 });
}

/**
 * Rejeu depuis zero, dans un processus neuf : une base migrée de zéro doit converger vers les
 * mêmes 38 listes sans rien réécrire dans le noyau. Deux bases et un noyau ne tiennent pas
 * ensemble dans la mémoire du banc, d'où le processus séparé.
 */
async function replay() {
  const fresh = await bench();
  const overview = await fresh.service.overview();
  assert.deepEqual(overview.totals, { configured: 38, enabled: 0, ready: 38, blocked: 0 });
  assert.equal(await enableAll(fresh.service), 38);
  await fresh.service.requestSync('sync');
  const converged = (await fresh.service.runSyncPass()) as Record<string, unknown>;
  assert.equal(converged.status, 'done');
  assert.equal(converged.unchanged, 38, JSON.stringify(converged));
  assert.equal(converged.reconciled, 0, JSON.stringify(converged));
  const status = await fresh.service.syncStatus();
  assert.equal(status.enabled, true);
  assert.equal(status.stale, false);
  assert.equal(status.lastStatus, 'ok');
  await fresh.db.close();
  report('7. Rejeu', { unchanged: converged.unchanged });
  report('OK', { listes: 38, etapes: 7 });
}

(replayOnly ? replay() : run()).catch((error) => {
  console.error('reference campaign failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
