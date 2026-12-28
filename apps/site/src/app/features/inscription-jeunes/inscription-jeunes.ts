import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { SHARED_IMPORTS } from '../../shared/shared-imports';
import { SeoService } from '../../core/seo/seo.service';
import { eventConfig } from '../../core/config/event.config';
import { youthJourneySteps } from '../../core/content/participation.content';
import { InsertHero } from '../../shared/components/insert-hero/insert-hero';
import { RevealOnScroll } from '../../shared/directives/reveal-on-scroll';
import { DossierPages } from './dossier-pages';
@Component({
  selector: 'app-inscription-jeunes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [...SHARED_IMPORTS, InsertHero, RevealOnScroll, DossierPages],
  templateUrl: './inscription-jeunes.html',
  styleUrl: './inscription-jeunes.scss',
})
export class InscriptionJeunes implements OnInit {
  private readonly seo = inject(SeoService);
  protected readonly steps = youthJourneySteps;
  protected readonly contactEmail = eventConfig.contacts.families;
  protected readonly ages = [12, 13, 14, 15, 16, 17, 18];
  protected readonly toPrepare = [
    'Les coordonnées du jeune et d’un représentant légal',
    'L’autorisation parentale de participation',
    'Une fiche sanitaire ou de renseignements santé',
    'La délégation de départ (le trajet est organisé par elle)',
  ];
  ngOnInit() {
    this.seo.apply({
      title: 'Inscription des jeunes',
      description:
        'Un espace famille pour compléter et suivre les inscriptions des jeunes à Alegria 2027.',
      canonicalPath: '/inscription/jeunes',
    });
  }
}
