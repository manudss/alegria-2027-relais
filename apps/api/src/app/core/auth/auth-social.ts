import { neonConfig } from './neon-auth';

/**
 * Connexion par fournisseur social.
 *
 * Fermee par defaut : sans `ALEGRIA_GOOGLE_ENABLED=true` et sans identite
 * managee configuree, aucune route sociale n'existe. Le fournisseur Google se
 * configure dans Better Auth manage, avec ses propres cles : l'application ne
 * detient aucun secret de fournisseur.
 */
function managedReady(env: NodeJS.ProcessEnv) {
  try {
    neonConfig(env);
    return true;
  } catch {
    return false;
  }
}

// Les deux noms sont lus pendant une version : la prod porte encore
// ALEGRIA_PROD_AUTH_GOOGLE_* et ne doit pas perdre la connexion Google au
// moment ou l'ancienne pile disparait. Le nouveau nom est celui a retenir.
function googleFlag(env: NodeJS.ProcessEnv, suffix: 'ENABLED' | 'LINK_EMAIL'): boolean {
  return env[`ALEGRIA_GOOGLE_${suffix}`] === 'true' || env[`ALEGRIA_PROD_AUTH_GOOGLE_${suffix}`] === 'true';
}

export function googleEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return googleFlag(env, 'ENABLED') && managedReady(env);
}

/**
 * Rattachement d'un compte existant a une identite Google.
 *
 * Decision produit distincte, donc fermee par defaut : quand le fournisseur
 * declare l'adresse verifiee et qu'un compte Alegria actif porte la meme adresse
 * sans etre deja rattache, l'identite est rattachee a ce compte. Jamais
 * l'inverse : une identite sans compte Alegria ne recoit aucun droit.
 */
export function googleLinkVerifiedEmail(env: NodeJS.ProcessEnv = process.env): boolean {
  return googleFlag(env, 'LINK_EMAIL') && googleEnabled(env);
}
