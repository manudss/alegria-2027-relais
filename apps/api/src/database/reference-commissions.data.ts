/**
 * Structure de référence des commissions (organigramme des bénévoles).
 *
 * Cette liste est la seule source des nœuds créés par migration : elle ne contient
 * aucune donnée de démonstration. Elle reste vide tant que la structure réelle n'a
 * pas été fournie, et la migration n'invente alors aucun nœud.
 *
 * Remplir AVANT la fusion de la migration : une migration déjà exécutée ne rejoue
 * pas, et la compléter ensuite demanderait une nouvelle migration.
 */
export type ReferenceOrganizationKind = 'COPIL' | 'COMMISSION' | 'SUB_COMMISSION' | 'TEAM';

export type ReferenceOrganizationNode = {
  /** Code stable : sert de clé d'idempotence, jamais réutilisé pour un autre nœud. */
  code: string;
  name: string;
  kind: ReferenceOrganizationKind;
  /** Code du nœud parent ; null pour le COPIL, obligatoire pour tout le reste. */
  parentCode: string | null;
};

export const REFERENCE_ORGANIZATION: readonly ReferenceOrganizationNode[] = [];
