import {
  JourneyStep,
  KeyFigure,
  ParticipationProfile,
  QuoteContent,
} from '../models/content.models';

/** Cartes d'orientation de la page « Participer ». */
export const participationProfiles: ParticipationProfile[] = [
  {
    id: 'jeune',
    title: 'Je suis jeune (12-18 ans)',
    description:
      'Tu as entre 12 et 18 ans et tu veux vivre un temps fort de rencontres, de prière et de fête ? Alegria est fait pour toi.',
    ctaLabel: 'Voir l’inscription jeunes',
    ctaLink: '/inscription/jeunes',
  },
  {
    id: 'famille',
    title: 'Je deviens famille d’accueil',
    description:
      'Proposez un hébergement pour les jeunes du rassemblement. La coordination vous accompagne et organise les affectations dans les familles.',
    ctaLabel: 'Proposer un accueil',
    ctaLink: '/inscription/familles',
  },
  {
    id: 'animateur',
    title: 'Je suis animateur',
    description:
      "Vous accompagnez un groupe de jeunes à l'année ? Retrouvez comment préparer et vivre Alegria avec votre équipe.",
    ctaLabel: 'Découvrir mon rôle',
    ctaLink: '/evenement',
  },
  {
    id: 'benevole',
    title: 'Je deviens bénévole ou volontaire',
    description:
      'Donnez de votre temps avant ou pendant le rassemblement pour que cette aventure collective soit possible.',
    ctaLabel: 'Voir l’inscription bénévoles',
    ctaLink: '/inscription/benevoles',
  },
  {
    id: 'responsable',
    title: 'Je suis responsable diocésain',
    description:
      'Vous accompagnez plusieurs groupes de votre diocèse ? Retrouvez les informations utiles pour coordonner leur venue.',
    ctaLabel: 'Voir la page Contact',
    ctaLink: '/contact',
  },
  {
    id: 'decouverte',
    title: 'Je découvre le MEJ',
    description:
      'Vous ne connaissez pas encore le MEJ mais vous êtes curieux de vivre cette expérience ? Vous êtes les bienvenus, Alegria est ouvert à tous.',
    ctaLabel: 'Découvrir l’événement',
    ctaLink: '/evenement',
  },
];

/** Parcours des foyers proposant un hébergement pour le rassemblement. */
export const familyJourneySteps: JourneyStep[] = [
  {
    title: 'Je propose un accueil',
    description: 'Je renseigne mes coordonnées, mes capacités et mes contraintes d’hébergement.',
  },
  {
    title: 'J’échange avec la coordination',
    description: 'Nous précisons ensemble les possibilités et les modalités d’accueil.',
  },
  {
    title: 'La coordination valide ma proposition',
    description: 'L’équipe confirme les conditions de l’accueil avec moi.',
  },
  {
    title: 'L’équipe affecte les jeunes',
    description: 'La coordination organise la répartition des jeunes dans les familles.',
  },
  {
    title: 'Je prépare l’accueil',
    description: 'Je prépare l’arrivée des jeunes avec les informations transmises par l’équipe.',
  },
];

/** Valeurs mises en avant sur la page Événement. */
export const eventValues: { title: string; description: string }[] = [
  {
    title: 'Rencontre',
    description: 'Se rencontrer entre jeunes venus de toute la France et du Christ.',
  },
  { title: 'Confiance', description: 'Vivre une expérience collective encadrée et sécurisée.' },
  { title: 'Joie', description: 'Célébrer, danser, rire et partager des moments de fête.' },
  { title: 'Engagement', description: 'S’engager pour soi, pour les autres et pour le monde.' },
  { title: 'Fraternité', description: 'Vivre en équipe, s’entraider et grandir ensemble.' },
  { title: 'Ouverture', description: 'Accueillir toutes celles et ceux qui découvrent le MEJ.' },
  {
    title: 'Foi',
    description: 'Vivre des temps spirituels accessibles à tous, croyants ou en recherche.',
  },
];

/** Chiffres clés — historiques (édition précédente), à mettre à jour avec les données 2027. */
export const previousEditionFigures: KeyFigure[] = [
  { value: '4 jours', label: 'de rassemblement national' },
  { value: 'Toute la France', label: 'de jeunes et diocèses représentés' },
  { value: '3 encadrants', label: 'animateurs, bénévoles et volontaires mobilisés' },
];

export const eventQuote: QuoteContent = {
  text: 'Croire en ce monde tel qu’il est, avec ses joies et ses difficultés, parce que nous croyons que Dieu y est à l’œuvre, ici et maintenant.',
  attribution: 'Esprit des rassemblements Alegria du MEJ',
};

export const youthJourneySteps = [
  {
    title: 'Créer ou retrouver mon espace',
    description: 'Une adresse e-mail vérifiée pour tous les dossiers de votre famille.',
  },
  {
    title: 'Compléter les dossiers par pages',
    description: 'Les informations sont enregistrées, vous pouvez revenir avant l’envoi final.',
  },
  {
    title: 'Relire et envoyer',
    description:
      'Documents, autorisations et suivi séparés pour chaque jeune. Paiement uniquement simulé.',
  },
];

/** Parcours d'un bénévole, de la candidature au rassemblement. */
export const volunteerJourneySteps = [
  { when: 'Maintenant', title: 'Je consulte les domaines de mission disponibles.' },
  {
    when: 'Maintenant',
    title: 'Je complète le formulaire de candidature avec mes disponibilités et compétences.',
  },
  {
    when: 'Après l’envoi',
    title: 'L’équipe d’organisation me recontacte pour préciser ma mission.',
  },
  {
    when: 'Avant l’événement',
    title: 'Je reçois les informations de formation et de préparation avant l’événement.',
  },
  {
    when: 'Du 31 octobre au 3 novembre',
    title: 'Je vis le rassemblement au sein de mon équipe de mission.',
  },
];

/** Ce que chaque bénévole reçoit pour vivre sa mission sereinement. */
export const volunteerPromises = [
  {
    title: 'Un accueil',
    description: 'Chaque bénévole est accueilli avant de commencer sa mission.',
  },
  {
    title: 'Une formation adaptée',
    description: 'Une formation pensée pour ta mission, avant l’événement.',
  },
  {
    title: 'Des consignes claires',
    description:
      'Les règles de sécurité du rassemblement et la posture à adopter vis-à-vis des mineurs.',
  },
  {
    title: 'Un responsable à tes côtés',
    description: 'Un ou une responsable de mission reste disponible tout au long du rassemblement.',
  },
];

/** Informations à préparer avant de candidater comme bénévole. */
export const volunteerChecklist = [
  'Tes coordonnées et ton âge',
  'Tes disponibilités (dates, durée envisagée)',
  'Tes compétences ou expériences utiles (premiers secours, logistique, animation…)',
  'Tes éventuels besoins particuliers (accessibilité, alimentation…)',
];
