import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { FAMILY_PAGES } from '@mej-allegria/shared';

export interface DossierPage {
  title: string;
  description: string;
  note?: string;
}

/** Ce que demande chaque page du dossier, dans l'ordre de l'espace famille. */
const DESCRIPTIONS: Record<(typeof FAMILY_PAGES)[number], Omit<DossierPage, 'title'>> = {
  Identité: {
    description:
      'Qui participe ? Le prénom, le nom et les informations qui identifient ce jeune. Cette page concerne ce jeune uniquement.',
  },
  'Contacts communs': {
    description:
      'Les coordonnées du responsable de l’espace, enregistrées une seule fois pour tous les jeunes de la famille.',
  },
  Participation: {
    description:
      'La présence souhaitée, l’hébergement à organiser et des précisions logistiques, sans aucune donnée de santé.',
  },
  'Santé et adaptations': {
    description:
      'Les informations de santé suivent un circuit confidentiel, séparé des champs administratifs.',
    note: 'Ne les indiquez jamais dans les autres pages ni par e-mail.',
  },
  'Documents et autorisations': {
    description:
      'Chaque document est propre à ce jeune : vous relisez le texte entier, sa version, puis vous attestez comme signataire.',
  },
  'Paiement simulé': {
    description: 'Une simulation de paiement : elle permet de voir l’étape, sans rien payer.',
    note: 'Aucune coordonnée bancaire n’est demandée.',
  },
  'Relire et envoyer': {
    description:
      'Vous relisez tout le dossier, puis vous l’envoyez. Jusque-là, rien n’est perdu : vous pouvez revenir quand vous voulez.',
  },
};

export const DOSSIER_PAGES: DossierPage[] = FAMILY_PAGES.map((title) => ({
  title,
  ...DESCRIPTIONS[title],
}));

/**
 * Aperçu interactif du dossier d'un jeune : on parcourt les pages de l'espace famille
 * pour voir ce qui est demandé, avec la progression et l'étiquette « Enregistré ».
 */
@Component({
  selector: 'app-dossier-pages',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dossier-pages.html',
  styleUrl: './dossier-pages.scss',
})
export class DossierPages {
  protected readonly pages = DOSSIER_PAGES;
  protected readonly current = signal(0);
  protected readonly page = computed(() => this.pages[this.current()]);

  select(index: number): void {
    this.current.set(Math.max(0, Math.min(this.pages.length - 1, index)));
  }
}
