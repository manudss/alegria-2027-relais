/**
 * Lecture des parametres de query string cote controleur.
 *
 * Nest transmet la valeur brute d'Express : `?q=a&q=b` et `?q[]=a` arrivent en
 * tableau, alors que les controleurs et les services attendent une chaine. Sans
 * normalisation, un tableau traverse la validation de type TypeScript et arrive
 * dans les requetes (alertes CodeQL « type confusion through parameter tampering »).
 */

/** Valeur textuelle d'un parametre de query, ou `undefined` si ce n'est pas du texte. */
export function queryText(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    const first = value.find((item) => typeof item === 'string');
    return typeof first === 'string' ? first : undefined;
  }
  return undefined;
}

/** Entier decimal positif d'un parametre de query, ou `undefined`. */
export function queryInt(value: unknown): number | undefined {
  const text = queryText(value);
  return text && /^\d+$/.test(text) ? Number(text) : undefined;
}
