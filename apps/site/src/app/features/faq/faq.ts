import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { SHARED_IMPORTS } from '../../shared/shared-imports';
import { SeoService } from '../../core/seo/seo.service';
import { faqCategories } from '../../core/content/faq.content';
import { FaqCategory } from '../../core/models/content.models';
import { InsertHero } from '../../shared/components/insert-hero/insert-hero';
import { RevealOnScroll } from '../../shared/directives/reveal-on-scroll';

/** Texte en minuscules et sans accents, pour une recherche tolérante. */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Catégories et questions qui correspondent au filtre de catégorie et à la recherche. */
export function filterFaq(
  categories: FaqCategory[],
  categoryId: string | null,
  query: string,
): FaqCategory[] {
  const needle = normalizeText(query);
  return categories
    .filter((category) => !categoryId || category.id === categoryId)
    .map((category) => ({
      ...category,
      items: needle
        ? category.items.filter((item) =>
            normalizeText(`${item.question} ${item.answer}`).includes(needle),
          )
        : category.items,
    }))
    .filter((category) => category.items.length > 0);
}

@Component({
  selector: 'app-faq',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SHARED_IMPORTS, InsertHero, RevealOnScroll],
  templateUrl: './faq.html',
  styleUrl: './faq.scss',
})
export class Faq implements OnInit {
  private readonly seo = inject(SeoService);
  private readonly route = inject(ActivatedRoute);

  protected readonly categories = faqCategories;
  protected readonly category = signal<string | null>(null);
  protected readonly query = signal('');
  protected readonly visible = computed(() =>
    filterFaq(this.categories, this.category(), this.query()),
  );
  protected readonly count = computed(() =>
    this.visible().reduce((total, c) => total + c.items.length, 0),
  );

  /** Identifiant de la question à ouvrir automatiquement, lu depuis le fragment d'URL (`#<categorie>-<id>`). */
  protected readonly initialOpenId = toSignal(
    this.route.fragment.pipe(map((fragment) => fragment ?? undefined)),
    { initialValue: undefined },
  );

  protected onSearch(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }

  protected resetFilters(): void {
    this.category.set(null);
    this.query.set('');
  }

  ngOnInit(): void {
    this.seo.apply({
      title: 'Foire aux questions',
      description:
        'Les réponses aux questions sur Alegria 2027 : inscription des jeunes, familles d’accueil, hébergement et informations pratiques.',
      canonicalPath: '/faq',
    });
  }
}
