import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { SHARED_IMPORTS } from '../../shared/shared-imports';
import { SeoService } from '../../core/seo/seo.service';
import { eventConfig } from '../../core/config/event.config';
import { InsertHero } from '../../shared/components/insert-hero/insert-hero';
import { RevealOnScroll } from '../../shared/directives/reveal-on-scroll';
import { RouteMap } from '../home/sections/route-map/route-map';

/** Moyens d'accès au Centre de Congrès ; ce qui n'est pas encore connu est marqué « à venir ». */
const ACCESS_MODES = [
  {
    title: 'En train',
    text: 'Le Centre de Congrès est accessible depuis la gare de Saint-Étienne Châteaucreux, à proximité du centre-ville de Saint-Étienne.',
    tbc: false,
    icon: 'M14 6h20a6 6 0 0 1 6 6v18a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6V12a6 6 0 0 1 6-6Zm-6 16h32M16 30h.01M32 30h.01M14 36l-4 6M34 36l4 6',
  },
  {
    title: 'En transports en commun',
    text: 'Les transports en commun de l’agglomération stéphanoise desservent le secteur.',
    tbc: false,
    icon: 'M10 8h28v26H10ZM10 22h28M16 34v6M32 34v6M16 28h.01M32 28h.01',
  },
  {
    title: 'À vélo',
    text: 'Les informations sur le stationnement vélo seront précisées ultérieurement.',
    tbc: true,
    icon: 'M12 34a7 7 0 1 0 0-.01ZM36 34a7 7 0 1 0 0-.01ZM12 34l8-14h12l4 14M20 20l-3-6h-4M28 12h5',
  },
  {
    title: 'En voiture',
    text: 'Les informations de stationnement voiture seront précisées ultérieurement.',
    tbc: true,
    icon: 'M8 30l4-12h24l4 12v8H8ZM8 30h32M14 38v4M34 38v4M15 34h.01M33 34h.01',
  },
];

@Component({
  selector: 'app-lieu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SHARED_IMPORTS, InsertHero, RevealOnScroll, RouteMap],
  templateUrl: './lieu.html',
  styles: `
    .lu-mode__icon {
      width: 3rem;
      height: 3rem;
      margin-bottom: 0.6rem;
      fill: none;
      stroke: var(--j-raspberry-deep);
      stroke-width: 3;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .lu-more {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
      gap: 1.75rem;
    }
    .lu-h2 {
      margin: 0 0 0.7rem;
      font-family: var(--j-font-display);
      font-weight: 900;
      font-size: 1.5rem;
    }
    address {
      font-style: normal;
      line-height: 1.6;
    }
  `,
})
export class Lieu implements OnInit {
  private readonly seo = inject(SeoService);

  protected readonly event = eventConfig;
  protected readonly modes = ACCESS_MODES;

  ngOnInit(): void {
    this.seo.apply({
      title: 'Lieu et accès',
      description:
        'Le Centre de Congrès de Saint-Étienne accueille Alegria 2027 : adresse, accès en train, transports en commun, vélo et voiture.',
      canonicalPath: '/lieu',
    });
  }
}
