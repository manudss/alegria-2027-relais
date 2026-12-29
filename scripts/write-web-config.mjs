import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = process.argv[2] ?? 'web';
const envKey = `${app.toUpperCase()}_API_URL`;

const configPath = resolve(`apps/${app}/public/app-config.json`);

const normalizeApiBaseUrl = (value) => {
  if (!value) return '';

  const trimmed = value.trim().replace(/\/+$/, '');
  return trimmed.endsWith('/api') ? trimmed.slice(0, -4) : trimmed;
};

// Version publiée : le numéro du paquet quand il est renseigné, et le commit court du build.
// Elle sert au contexte joint aux signalements (« v1.4.2 · c95f005 »), jamais à autre chose.
// La version du paquet se lit à la racine du dépôt, jamais dans le répertoire courant : le
// script tourne aussi depuis un dossier temporaire dans ses tests.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let packageVersion = null;
try {
  packageVersion = JSON.parse(await readFile(resolve(repoRoot, 'package.json'), 'utf8')).version ?? null;
} catch {
  packageVersion = null;
}
const shortCommit = (process.env.GITHUB_SHA ?? '').trim().slice(0, 7);
const appVersion =
  [packageVersion && packageVersion !== '0.0.0' ? packageVersion : null, shortCommit]
    .filter(Boolean)
    .join('+') || 'dev';

const config = {
  apiBaseUrl: normalizeApiBaseUrl(process.env[envKey] ?? process.env.WEB_API_URL),
  appVersion,
};
const organizationPreviewOrigin = process.env.WEB_ORGANIZATION_PREVIEW_ORIGIN;
if (app === 'web' && organizationPreviewOrigin) {
  if (config.apiBaseUrl || !/^https:\/\/al-pr[1-9][0-9]{0,5}-(?:full-[1-9][0-9]{0,19}-[1-9][0-9]{0,5}|api-[1-9][0-9]{0,18})\.onrender\.com$/.test(organizationPreviewOrigin)) {
    throw new Error('Organization preview requires an exact full Render preview origin and a same-origin API.');
  }
  config.organizationPreviewOrigin = organizationPreviewOrigin;
}

await mkdir(dirname(configPath), { recursive: true });
await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
console.log(`Runtime ${app} config written to ${configPath}`);
