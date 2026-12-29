import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [arg, target] = process.argv.slice(2);
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const banned = new Set(['vite', '@angular-devkit/build-angular', '@angular/build', 'piscina', 'shell-quote', 'websocket-driver']);
// Paquets dont seul le front a besoin : ils vivent dans les dependances du manifeste
// racine du monorepo, mais n'ont rien a faire dans l'inventaire d'execution de l'API.
const webOnly = new Set(['@fontsource-variable/fraunces', '@fontsource/caveat']);
if (arg === '--verify') {
  const tree = read(target);
  const packages = new Set();
  function visit({ dependencies = {} }) {
    for (const [name, entry] of Object.entries(dependencies)) {
      packages.add(name);
      visit(entry);
    }
  }
  visit(tree);
  const absent = [...banned].every(name => !packages.has(name));
  if (!absent || !packages.has('pg') || !packages.has('@nestjs/core')) {
    throw new Error('The production runtime must contain the compiled API dependencies and no build/development packages.');
  }
  console.log(`Production inventory: ${packages.size} package names; six reported critical build/development packages absent.`);
} else {
  const generated = read(join(arg, 'package.json'));
  const generatedLock = read(join(arg, 'package-lock.json'));
  const manifest = read(join(target, 'package.json'));
  const locked = read(join(target, 'package-lock.json'));
  // TypeORM loads its PostgreSQL driver dynamically; Nx does not list it as a direct import.
  const expected = { ...generated.dependencies, pg: generatedLock.packages['node_modules/pg']?.version };
  const runtimeManifest = Object.fromEntries(
    Object.entries(manifest.dependencies ?? {}).filter(([name]) => !webOnly.has(name)),
  );
  const unexpected = Object.keys(runtimeManifest).filter((name) => !(name in expected));
  const installedNames = Object.keys(locked.packages);
  if (!/^\d+\.\d+\.\d+$/.test(expected.pg ?? '') || !expected['@nestjs/core'] || !expected.typeorm ||
      Object.keys(expected).length !== Object.keys(runtimeManifest).length ||
      unexpected.length !== 0 ||
      !Object.entries(expected).every(([name,version]) => runtimeManifest[name] === version) ||
      installedNames.some(path => [...banned].some(name => path.endsWith(`/node_modules/${name}`) || path === `node_modules/${name}`))) {
    throw new Error('The locked VPS runtime dependencies no longer match the compiled API or contain build-only packages.');
  }
}
