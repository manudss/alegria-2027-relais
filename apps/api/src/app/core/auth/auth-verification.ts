import { authMailEnabled } from './neon-auth';

/**
 * Validation de l'adresse e-mail.
 *
 * Meme interrupteur que les liens de connexion : sans fournisseur d'e-mail
 * configure et sans mode ouvert, aucune demande de validation n'est servie.
 * L'application ne bloque pas la connexion : elle demande la validation et
 * laisse entrer, pour ne pas transformer un oubli en perte d'acces.
 */
export function emailVerificationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return authMailEnabled(env);
}
