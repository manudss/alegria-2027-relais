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
import { participationProfiles } from '../../core/content/participation.content';
import { InsertHero } from '../../shared/components/insert-hero/insert-hero';
import { RevealOnScroll } from '../../shared/directives/reveal-on-scroll';

export type AgeAnswer = 'jeune' | 'adulte';

/** Ce que l'adulte souhaite faire, et le parcours qui y répond. */
export const ADULT_WISHES: { id: string; label: string; profile: string }[] = [
  { id: 'heberger', label: 'Héberger des jeunes', profile: 'famille' },
  { id: 'aider', label: 'Donner de mon temps', profile: 'benevole' },
  { id: 'accompagner', label: 'Accompagner un groupe', profile: 'animateur' },
  { id: 'coordonner', label: 'Coordonner mon diocèse', profile: 'responsable' },
  { id: 'decouvrir', label: 'Découvrir le MEJ', profile: 'decouverte' },
];

/** Parcours mis en avant selon les réponses ; vide tant que rien n'est choisi. */
export function suggestedProfile(age: AgeAnswer | null, wish: string | null): string | null {
  if (age === 'jeune') return 'jeune';
  if (age === 'adulte' && wish) return ADULT_WISHES.find((w) => w.id === wish)?.profile ?? null;
  return null;
}

@Component({
  selector: 'app-participer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SHARED_IMPORTS, InsertHero, RevealOnScroll],
  templateUrl: './participer.html',
  styleUrl: './participer.scss',
})
export class Participer implements OnInit {
  private readonly seo = inject(SeoService);

  protected readonly profiles = participationProfiles;
  protected readonly wishes = ADULT_WISHES;
  protected readonly age = signal<AgeAnswer | null>(null);
  protected readonly wish = signal<string | null>(null);
  protected readonly suggestion = computed(() => suggestedProfile(this.age(), this.wish()));
  protected readonly suggestedTitle = computed(
    () => this.profiles.find((p) => p.id === this.suggestion())?.title ?? '',
  );

  protected setAge(value: AgeAnswer): void {
    this.age.set(value);
    this.wish.set(null);
  }

  protected reset(): void {
    this.age.set(null);
    this.wish.set(null);
  }

  ngOnInit(): void {
    this.seo.apply({
      title: 'Participer',
      description:
        'Jeune, famille, animateur, bénévole ou responsable diocésain : découvrez comment participer à Alegria 2027.',
      canonicalPath: '/participer',
    });
  }
}
