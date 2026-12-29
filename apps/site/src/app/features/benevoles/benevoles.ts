import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { SHARED_IMPORTS } from '../../shared/shared-imports';
import { SeoService } from '../../core/seo/seo.service';
import { eventConfig, resolveRegistrationLink } from '../../core/config/event.config';
import { volunteerJourneySteps, volunteerPromises } from '../../core/content/participation.content';
import { InsertHero } from '../../shared/components/insert-hero/insert-hero';
import { MissionFinder } from '../../shared/components/mission-finder/mission-finder';
import { RevealOnScroll } from '../../shared/directives/reveal-on-scroll';

@Component({
  selector: 'app-benevoles',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SHARED_IMPORTS, InsertHero, MissionFinder, RevealOnScroll],
  templateUrl: './benevoles.html',
  styleUrl: './benevoles.scss',
})
export class Benevoles implements OnInit {
  private readonly seo = inject(SeoService);

  protected readonly journey = volunteerJourneySteps;
  protected readonly promises = volunteerPromises;
  protected readonly registrationLink = resolveRegistrationLink(
    eventConfig.registrationLinks.volunteers,
  );

  ngOnInit(): void {
    this.seo.apply({
      title: 'Devenir bénévole',
      description:
        'Rejoignez l’équipe de bénévoles et volontaires d’Alegria 2027 : missions, engagement et accompagnement.',
      canonicalPath: '/benevoles',
    });
  }
}
