#!/usr/bin/env node
/**
 * Construit le plan additif revu d'une base cible, pour une release qui porte des migrations.
 *
 * Le mecanisme de production exige un plan signe : la source exacte, l'empreinte du registre
 * avant, la liste ordonnee des migrations en attente, et l'empreinte du registre apres. Ce
 * programme le produit a partir de la base reelle et du dossier des migrations ; il n'ecrit
 * rien, il imprime. La relecture reste humaine : on lit la liste avant de la passer au pas
 * persistant.
 *
 * Usage :
 *   DATABASE_URL_DIRECT=postgres://... node scripts/ovh-additive-plan.mjs <sha40>
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

/**
 * Empreinte du registre : sha256 du JSON des lignes, exactement comme
 * `ledgerDigest` de `apps/api/src/database/seeds/ovh-initial-test-contents.ts`.
 * Le test `apps/api/src/database/ovh-additive-plan.spec.ts` verifie que les deux
 * implementations donnent la meme valeur : elles ne peuvent pas deriver en silence.
 */
export const ledgerDigest = (rows) => createHash('sha256').update(JSON.stringify(rows)).digest('hex');

const MIGRATIONS = 'apps/api/src/database/migrations';
const FILE = /^(\d{13})-([A-Za-z0-9_-]+)\.ts$/;

/** Migrations du dossier, nom de classe lu dans le fichier : c'est ce que TypeORM inscrit. */
export const migrationEntries = (directory = MIGRATIONS) =>
  readdirSync(directory)
    .filter((file) => FILE.test(file))
    .map((file) => {
      const [, timestamp, suffix] = FILE.exec(file);
      const source = readFileSync(`${directory}/${file}`, 'utf8');
      const declared = /export class ([A-Za-z0-9_]+)/.exec(source)?.[1];
      if (!declared) throw new Error(`Migration sans classe exportee : ${file}`);
      if (declared !== `${suffix}${timestamp}`) {
        throw new Error(`Nom de classe inattendu dans ${file} : ${declared}`);
      }
      return { name: declared, timestamp };
    })
    .sort((left, right) => Number(left.timestamp) - Number(right.timestamp));

/** Plan revu : ce que la base a deja, ce qu'elle va recevoir, et les deux empreintes. */
export const planFrom = (ledger, entries, source) => {
  if (!/^[0-9a-f]{40}$/.test(source)) throw new Error('Source attendue : 40 caracteres hexadecimaux.');
  if (!ledger.length) throw new Error('Registre vide : ce n est pas une base de production.');
  const known = new Set(ledger.map((row) => row.name));
  const last = Number(ledger.at(-1)?.timestamp);
  const pending = entries.filter((entry) => !known.has(entry.name) && Number(entry.timestamp) > last);
  return {
    source,
    ledgerBefore: ledgerDigest(ledger),
    ledgerAfter: ledgerDigest([...ledger, ...pending]),
    migrations: pending,
  };
};

const main = async () => {
  const source = process.argv[2] ?? process.env.OVH_AUTH_SOURCE_COMMIT ?? '';
  const url = process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL ?? '';
  if (!url) throw new Error('DATABASE_URL_DIRECT est requis : le plan se lit sur la base cible.');
  const { Client } = await import('pg');
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query(
      'SELECT name,"timestamp"::text AS timestamp FROM public.migrations ORDER BY id',
    );
    const plan = planFrom(rows, migrationEntries(), source);
    process.stdout.write(`${JSON.stringify(plan)}\n`);
    process.stderr.write(`${plan.migrations.length} migration(s) en attente.\n`);
  } finally {
    await client.end();
  }
};

if (process.argv[1]?.endsWith('ovh-additive-plan.mjs')) {
  await main();
}
