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

export function googleEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.ALEGRIA_GOOGLE_ENABLED === 'true' && managedReady(env);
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
  return env.ALEGRIA_GOOGLE_LINK_EMAIL === 'true' && googleEnabled(env);
}
