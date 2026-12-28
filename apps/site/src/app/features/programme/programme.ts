import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { SHARED_IMPORTS } from '../../shared/shared-imports';
import { SeoService } from '../../core/seo/seo.service';
import { beatitudeDays } from '../../core/content/rassemblement.content';
import { InsertHero } from '../../shared/components/insert-hero/insert-hero';
import { RevealOnScroll } from '../../shared/directives/reveal-on-scroll';
import { Planning } from '../home/sections/planning/planning';

@Component({
  selector: 'app-programme',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SHARED_IMPORTS, InsertHero, RevealOnScroll, Planning],
  templateUrl: './programme.html',
  styles: `
    .pg-day {
      margin: 0 0 0.4rem !important;
      font-size: 0.8rem;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }
    .pg-joy {
      margin-top: 0.8rem !important;
      font-weight: 700;
    }
  `,
})
export class Programme implements OnInit {
  private readonly seo = inject(SeoService);

  protected readonly beatitudes = beatitudeDays;

  ngOnInit(): void {
    this.seo.apply({
      title: 'Programme',
      description:
        'Le planning des quatre jours d’Alegria 2027 : une béatitude par jour, des temps tous ensemble et des temps pour les TA et les ES.',
      canonicalPath: '/programme',
    });
  }
}
