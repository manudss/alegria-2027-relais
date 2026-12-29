/**
 * Configuration de référence des listes de diffusion : deux listes par nœud classé de
 * l'organigramme (COPIL, commission, sous-commission), plus la liste générale du COPIL.
 *
 * - `alegria-<nœud>` est la liste d'équipe : les membres du nœud discutent entre eux, et tout
 *   le monde peut écrire, y compris un expéditeur extérieur, sans modération (politique
 *   « discussion d'équipe », audience « le nœud seul »).
 * - `alegria-tous-<nœud>` est la liste de diffusion : seuls les responsables du nœud écrivent,
 *   et elle arrose le nœud et tout ce qui est rattaché en dessous. La diffusion du COPIL
 *   s'appelle `alegria-tous-benevoles` : elle ne parle pas au COPIL seul, mais à tous les
 *   bénévoles.
 *
 * Le préfixe `tous-` est la convention d'adresse, pas un réglage : l'écran s'en sert pour
 * distinguer les deux listes d'un même nœud, et l'audience de la diffusion reste hiérarchique.
 *
 * Cette liste est la seule source des listes créées par migration (et par l'action
 * « compléter le référentiel »). Les codes de nœud sont ceux de l'organigramme : un nœud absent
 * n'est pas créé ici, il est simplement ignoré, sans erreur.
 *
 * Une partie locale ne change plus ensuite : renommer un nœud ne renomme pas l'alias.
 */
export type ReferenceMailingListKind = 'COPIL' | 'COMMISSION' | 'SUB_COMMISSION';

/** `team` : discussion interne au nœud. `broadcast` : diffusion des responsables vers le dessous. */
export type ReferenceMailingListRole = 'team' | 'broadcast';

export type ReferenceMailingList = {
  /** Code stable du nœud d'organigramme porteur de la liste. */
  teamCode: string;
  /** Partie locale de l'alias, dans l'espace `alegria-`. */
  localPart: string;
  kind: ReferenceMailingListKind;
  role: ReferenceMailingListRole;
  policy: 'team-discussion' | 'moderated-broadcast' | 'copil-broadcast';
  audience:
    | 'only-team'
    | 'team-and-descendants'
    | 'preparation-instance'
    | 'preparation-branch'
    | 'operational-branch'
    | 'all-volunteers';
  /** Nœud dont les membres gèrent la liste (propriété et modération). */
  managerTeamCode: string;
};

/**
 * Les deux listes d'un même nœud : équipe sur l'alias court, diffusion sur `tous-`. La diffusion
 * du COPIL porte son propre nom (`tous-benevoles`) : elle arrose tous les bénévoles, pas le COPIL.
 */
function node(
  teamCode: string,
  slug: string,
  kind: ReferenceMailingListKind,
  broadcastSlug = slug,
): readonly ReferenceMailingList[] {
  const copil = kind === 'COPIL';
  return [
    {
      teamCode,
      localPart: `alegria-${slug}`,
      kind,
      role: 'team',
      policy: 'team-discussion',
      audience: 'only-team',
      managerTeamCode: teamCode,
    },
    {
      teamCode,
      localPart: `alegria-tous-${broadcastSlug}`,
      kind,
      role: 'broadcast',
      policy: copil ? 'copil-broadcast' : 'moderated-broadcast',
      audience: copil ? 'all-volunteers' : 'team-and-descendants',
      managerTeamCode: teamCode,
    },
  ];
}

export const REFERENCE_MAILING_LISTS: readonly ReferenceMailingList[] = [
  ...node('ORG_COPIL', 'copil', 'COPIL', 'benevoles'),
  ...node('ORG_ANIMATION', 'animation', 'COMMISSION'),
  ...node('ORG_ANIMATION_SPI', 'animation-spi', 'COMMISSION'),
  ...node('ORG_COMMUNICATION', 'communication', 'COMMISSION'),
  ...node('ORG_FINANCES', 'finances', 'COMMISSION'),
  ...node('ORG_LIEN_EXTERNE', 'lien-externe', 'COMMISSION'),
  ...node('ORG_LOGISTIQUE', 'logistique', 'COMMISSION'),
  ...node('ORG_MUSIQUE', 'musique', 'COMMISSION'),
  ...node('ORG_COM_GRAPHISME', 'communication-graphisme', 'SUB_COMMISSION'),
  ...node('ORG_COM_NUMERIQUE', 'communication-numerique', 'SUB_COMMISSION'),
  ...node('ORG_COM_PRESSE', 'communication-presse', 'SUB_COMMISSION'),
  ...node('ORG_FIN_COMPTABILITE', 'finances-comptabilite', 'SUB_COMMISSION'),
  ...node('ORG_LOG_INSCRIPTIONS', 'logistique-inscriptions', 'SUB_COMMISSION'),
  ...node('ORG_LOG_LOGEMENT', 'logistique-hebergement', 'SUB_COMMISSION'),
  ...node('ORG_LOG_MATERIEL', 'logistique-materiels', 'SUB_COMMISSION'),
  ...node('ORG_LOG_REPAS', 'logistique-restauration', 'SUB_COMMISSION'),
  ...node('ORG_LOG_SANTE', 'logistique-sante', 'SUB_COMMISSION'),
  ...node('ORG_LOG_SECURITE', 'logistique-securite', 'SUB_COMMISSION'),
  ...node('ORG_LOG_TRANSPORT', 'logistique-transport', 'SUB_COMMISSION'),
];
