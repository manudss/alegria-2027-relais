#!/usr/bin/env node
/**
 * Garde des listes deroulantes : aucun `<select>` natif dans l'application web.
 *
 * Un select accepte est un select Taiga UI, soit `<select tuiSelect [items]>`,
 * soit le composant du projet `app-select-field`. Voir
 * `.agents/skills/taiga-selects/SKILL.md`.
 *
 * La dette restante est listee dans `SELECTS_DEBT` (scripts/check-taiga-selects.mjs) :
 * chaque fichier qui y figure peut encore porter un select natif, et le test
 * `check-taiga-selects.test.mjs` refuse toute nouvelle occurrence ainsi que toute
 * entree devenue inutile. La liste ne peut donc que diminuer.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Fichiers encore porteurs d'un select natif, a convertir avec leur ecran. */
export const SELECTS_DEBT = [
  'apps/web/src/app/features/access-control/access-audit.page.ts',
  'apps/web/src/app/features/access-control/badge-print.page.html',
  'apps/web/src/app/features/access-control/badges-stock.page.ts',
  'apps/web/src/app/features/access-control/scan-config.page.ts',
  'apps/web/src/app/features/access-control/scanner-grants.page.ts',
  'apps/web/src/app/features/access-reporting/access-reporting.page.ts',
  'apps/web/src/app/features/access-reporting/detail-report.page.html',
  'apps/web/src/app/features/access-reporting/expected-groups.page.html',
  'apps/web/src/app/features/access-reporting/expected-report.page.html',
  'apps/web/src/app/features/access-reporting/group-history.page.html',
  'apps/web/src/app/features/access-reporting/person-history.page.html',
  'apps/web/src/app/features/family-registrations/family-health-staff.ts',
  'apps/web/src/app/features/family-registrations/family-registrations.ts',
  'apps/web/src/app/features/family-registrations/registration-dossier.ts',
  'apps/web/src/app/features/mailing-lists/mailing-lists.page.ts',
  'apps/web/src/app/features/programme/fiche-evenement/fiche-evenement.html',
  'apps/web/src/app/features/programme/programme.html',
  'apps/web/src/app/features/volunteer-audit-logs/volunteer-audit-logs.html',
  'apps/web/src/app/features/volunteers/volunteers.html',
  'apps/web/src/app/pages/jour-j.html',
  'apps/web/src/app/pages/parametres-roles.html',
  'apps/web/src/app/shared/event-date-selector/event-date-selector.component.html',
];

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git']);

/** Commentaires retires : un `<select>` cite dans une explication n'est pas un champ. */
const stripComments = (source) =>
  source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');

const walk = (dir, out = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.(html|ts)$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name)) out.push(path);
  }
  return out;
};

/** Selects natifs d'un fichier : balises `<select>` sans l'attribut `tuiSelect`. */
export const nativeSelects = (path) => {
  const source = stripComments(readFileSync(path, 'utf8'));
  const found = [];
  for (const match of source.matchAll(/<select\b[^>]*>/g)) {
    if (/\btuiSelect\b/.test(match[0])) continue;
    const line = source.slice(0, match.index).split('\n').length;
    found.push({ line, tag: match[0].replace(/\s+/g, ' ').trim() });
  }
  return found;
};

/** Tous les fichiers de `apps/web/src` qui portent encore un select natif. */
export const offenders = (root = process.cwd()) => {
  const base = join(root, 'apps', 'web', 'src');
  return walk(base)
    .map((path) => ({ file: relative(root, path).replaceAll('\\', '/'), selects: nativeSelects(path) }))
    .filter((entry) => entry.selects.length > 0);
};

if (process.argv[1]?.endsWith('check-taiga-selects.mjs')) {
  const list = offenders();
  const unknown = list.filter((entry) => !SELECTS_DEBT.includes(entry.file));
  const stale = SELECTS_DEBT.filter((file) => !list.some((entry) => entry.file === file));
  for (const entry of unknown) {
    for (const select of entry.selects) {
      console.error(`${entry.file}:${select.line} select natif : ${select.tag}`);
    }
  }
  if (stale.length) console.error(`Entrees de dette devenues inutiles : ${stale.join(', ')}`);
  if (unknown.length || stale.length) process.exit(1);
  console.log(`Aucun select natif hors dette (${SELECTS_DEBT.length} fichier(s) en dette).`);
}
