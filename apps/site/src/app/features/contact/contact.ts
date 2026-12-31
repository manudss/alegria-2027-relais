import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { SHARED_IMPORTS } from '../../shared/shared-imports';
import { SeoService } from '../../core/seo/seo.service';
import { eventConfig } from '../../core/config/event.config';
import { InsertHero } from '../../shared/components/insert-hero/insert-hero';
import { RevealOnScroll } from '../../shared/directives/reveal-on-scroll';
import { ProtectedEmail } from '../../shared/components/protected-email/protected-email';

type ContactKey = 'general' | 'families' | 'volunteers';

export interface ContactMotif {
  id: string;
  label: string;
  /** Adresse de eventConfig.contacts à utiliser. */
  contact: ContactKey;
  /** Page utile en attendant, ou pour se renseigner d'abord. */
  page: { link: string; label: string };
}

export const CONTACT_MOTIFS: ContactMotif[] = [
  {
    id: 'general',
    label: 'Question générale sur le rassemblement',
    contact: 'general',
    page: { link: '/faq', label: 'Lire la FAQ' },
  },
  {
    id: 'famille',
    label: 'Proposition d’hébergement ou question d’une famille d’accueil',
    contact: 'families',
    page: { link: '/inscription/familles', label: 'Devenir famille d’accueil' },
  },
  {
    id: 'benevole',
    label: 'Candidature ou question de bénévole/volontaire',
    contact: 'volunteers',
    page: { link: '/benevoles', label: 'Voir les missions bénévoles' },
  },
  {
    id: 'responsable',
    label: 'Question d’un responsable diocésain ou d’un partenaire',
    contact: 'general',
    page: { link: '/participer', label: 'Voir les façons de participer' },
  },
];

@Component({
  selector: 'app-contact',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SHARED_IMPORTS, InsertHero, RevealOnScroll, ProtectedEmail ],
  templateUrl: './contact.html',
  styleUrl: './contact.scss',
})
export class Contact implements OnInit {
  private readonly seo = inject(SeoService);

  protected readonly event = eventConfig;
  protected readonly motifs = CONTACT_MOTIFS;
  protected readonly motifId = signal<string | null>(null);
  protected readonly motif = computed(
    () => this.motifs.find((m) => m.id === this.motifId()) ?? null,
  );
  protected readonly email = computed(() => {
    const motif = this.motif();
    return motif ? this.event.contacts[motif.contact] : '';
  });

  ngOnInit(): void {
    this.seo.apply({
      title: 'Contact',
      description:
        'Les contacts utiles pour vos questions sur Alegria 2027 : familles, bénévoles et organisation générale.',
      canonicalPath: '/contact',
    });
  }
}
