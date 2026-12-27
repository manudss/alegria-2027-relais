/**
 * Structure de référence des commissions (organigramme des bénévoles).
 *
 * Cette liste est la seule source des nœuds créés par migration : elle reprend la
 * structure réelle de l'association (19 nœuds : 1 COPIL, 7 commissions, 11
 * sous-commissions), relevée sur la base de préproduction le 27/12. Aucune donnée
 * de démonstration.
 *
 * Toute évolution de structure ultérieure demande une nouvelle migration : celle-ci
 * ne rejoue pas et n'écrase rien.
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

export const REFERENCE_ORGANIZATION: readonly ReferenceOrganizationNode[] = [
  { code: 'ORG_COPIL', name: 'COPIL', kind: 'COPIL', parentCode: null },
  { code: 'ORG_ANIMATION', name: 'Animation', kind: 'COMMISSION', parentCode: 'ORG_COPIL' },
  { code: 'ORG_ANIMATION_SPI', name: 'Animation Spi', kind: 'COMMISSION', parentCode: 'ORG_COPIL' },
  { code: 'ORG_COMMUNICATION', name: 'Communication', kind: 'COMMISSION', parentCode: 'ORG_COPIL' },
  { code: 'ORG_FINANCES', name: 'Finances', kind: 'COMMISSION', parentCode: 'ORG_COPIL' },
  { code: 'ORG_LIEN_EXTERNE', name: 'Lien externe', kind: 'COMMISSION', parentCode: 'ORG_COPIL' },
  { code: 'ORG_LOGISTIQUE', name: 'Logistique', kind: 'COMMISSION', parentCode: 'ORG_COPIL' },
  { code: 'ORG_MUSIQUE', name: 'Musique', kind: 'COMMISSION', parentCode: 'ORG_COPIL' },
  { code: 'ORG_COM_GRAPHISME', name: 'Graphisme', kind: 'SUB_COMMISSION', parentCode: 'ORG_COMMUNICATION' },
  { code: 'ORG_COM_NUMERIQUE', name: 'Numérique', kind: 'SUB_COMMISSION', parentCode: 'ORG_COMMUNICATION' },
  { code: 'ORG_COM_PRESSE', name: 'Presse', kind: 'SUB_COMMISSION', parentCode: 'ORG_COMMUNICATION' },
  { code: 'ORG_FIN_COMPTABILITE', name: 'Comptabilité', kind: 'SUB_COMMISSION', parentCode: 'ORG_FINANCES' },
  { code: 'ORG_LOG_INSCRIPTIONS', name: 'Inscriptions', kind: 'SUB_COMMISSION', parentCode: 'ORG_LOGISTIQUE' },
  { code: 'ORG_LOG_LOGEMENT', name: 'Hébergement', kind: 'SUB_COMMISSION', parentCode: 'ORG_LOGISTIQUE' },
  { code: 'ORG_LOG_MATERIEL', name: 'Matériels', kind: 'SUB_COMMISSION', parentCode: 'ORG_LOGISTIQUE' },
  { code: 'ORG_LOG_REPAS', name: 'Restauration', kind: 'SUB_COMMISSION', parentCode: 'ORG_LOGISTIQUE' },
  { code: 'ORG_LOG_SANTE', name: 'Santé', kind: 'SUB_COMMISSION', parentCode: 'ORG_LOGISTIQUE' },
  { code: 'ORG_LOG_SECURITE', name: 'Sécurité', kind: 'SUB_COMMISSION', parentCode: 'ORG_LOGISTIQUE' },
  { code: 'ORG_LOG_TRANSPORT', name: 'Transport', kind: 'SUB_COMMISSION', parentCode: 'ORG_LOGISTIQUE' },
];
