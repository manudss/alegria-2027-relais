/**
 * Titre d'onglet commun aux trois applis.
 *
 * Emmanuel, 31/12 : « les trois pages sont l'intranet, le site et l'appli mobile.
 * Les noms ne sont pas cohérents, on voit difficilement la différence ». Un seul
 * motif, donc : le nom de la page, puis Alegria 2027, puis l'appli.
 *
 * En préproduction, le titre porte « (test) » : les trois hôtes de test
 * (test-intranet, test-site, test-m) servent le même code que la production, donc
 * la différence ne peut venir que du nom d'hôte, pas de la construction.
 */
export type AlegriaApp = 'Intranet' | 'Site' | 'Mobile';

/** Suffixe ajouté en préproduction, et seulement là. */
export function isTestHost(hostname: string): boolean {
  return hostname.startsWith('test-');
}

export function formatPageTitle(
  page: string,
  app: AlegriaApp,
  hostname: string = globalThis.location?.hostname ?? '',
): string {
  const name = page.trim();
  const suffix = isTestHost(hostname) ? ' (test)' : '';
  return `${name} · Alegria 2027 · ${app}${suffix}`;
}

/** Titre par défaut, avant qu'une page n'annonce le sien. */
export function defaultPageTitle(app: AlegriaApp, hostname?: string): string {
  return formatPageTitle('Accueil', app, hostname);
}
