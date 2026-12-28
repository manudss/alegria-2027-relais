import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { RevealOnScroll } from '../../../../shared/directives/reveal-on-scroll';
import { planningAudiences, planningDays } from '../../../../core/content/rassemblement.content';
import { PlanningAudience } from '../../../../core/models/content.models';

/** Filtre du planning : tout le rassemblement, ou les temps d'une tranche d'âge. */
export type PlanningFilter = 'all' | Exclude<PlanningAudience, 'Tous'>;

/** Un temps est mis en avant s'il concerne le public choisi ou tout le rassemblement. */
export function matchesFilter(audience: PlanningAudience, filter: PlanningFilter): boolean {
  return filter === 'all' || audience === 'Tous' || audience === filter;
}

/** Planning des quatre jours, présenté comme des pages de carnet. */
@Component({
  selector: 'app-planning',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RevealOnScroll],
  templateUrl: './planning.html',
  styleUrl: './planning.scss',
})
export class Planning {
  protected readonly audiences = planningAudiences;
  protected readonly days = planningDays;
  protected readonly tilts = ['-1.2deg', '0.8deg', '-0.6deg', '1.2deg'];

  /** Affiche le filtre TA, ES ou tout le rassemblement (page Programme). */
  readonly filterable = input(false);
  protected readonly filter = signal<PlanningFilter>('all');
  protected readonly filters: { id: PlanningFilter; label: string }[] = [
    { id: 'all', label: 'Tout le planning' },
    { id: 'TA', label: 'Témoins Aujourd’hui (TA)' },
    { id: 'ES', label: 'Équipes Espérance (ES)' },
  ];
  protected readonly matches = matchesFilter;
}
