/**
 * Normalisations d'entree partagees par les services.
 *
 * Les deux motifs d'origine, `^[^@\s]+@[^@\s]+\.[^@\s]+$` et `^_+|_+$`, peuvent
 * prendre un temps quadratique sur une entree longue et mal formee : c'est ce que
 * signalent les alertes CodeQL « polynomial regular expression used on uncontrolled
 * data ». Les versions ci-dessous bornent la longueur avant toute expression
 * reguliere et n'utilisent plus de motif ambigu, pour un cout lineaire.
 */

/** Longueur maximale d'une adresse email acceptee (RFC 5321). */
export const MAX_EMAIL_LENGTH = 254;

/**
 * Adresse email acceptable : une partie locale non vide, un seul `@`, un domaine
 * d'au moins deux etiquettes non vides, sans espace. Meme ensemble accepte que
 * l'ancienne expression, moins les points vides (`a..b`, `a.b.`).
 */
export function isValidEmail(value: string): boolean {
  if (value.length > MAX_EMAIL_LENGTH || /\s/.test(value)) {
    return false;
  }
  const at = value.indexOf('@');
  if (at <= 0 || at !== value.lastIndexOf('@') || at === value.length - 1) {
    return false;
  }
  if (at > 64) {
    return false;
  }
  const labels = value.slice(at + 1).split('.');
  return labels.length >= 2 && labels.every((label) => label.length > 0 && label.length <= 63);
}

/**
 * Retire les `_` de tete et de queue en temps lineaire, sans expression reguliere
 * (remplace `^_+|_+$`).
 */
export function stripEdgeUnderscores(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value.charCodeAt(start) === 95) {
    start += 1;
  }
  while (end > start && value.charCodeAt(end - 1) === 95) {
    end -= 1;
  }
  return value.slice(start, end);
}
