import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RevealOnScroll } from '../../directives/reveal-on-scroll';

/** Couleur de fond du bandeau, toujours une couleur du logo Alegria. */
export type InsertHeroTone = 'pink' | 'ink' | 'amber' | 'raspberry' | 'cream';

export interface HandLetter {
  ch: string;
  delay: string;
}

/**
 * Découpe la ligne manuscrite en mots puis en lettres, chacune avec son délai d'apparition :
 * les lettres d'un mot se suivent vite, une pause marque le lever de plume entre deux mots,
 * et un léger écart d'une lettre à l'autre donne un rythme de main.
 */
export function handwritingLetters(text: string, start = 0): HandLetter[][] {
  let t = start;
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word, wi) => {
      const letters = Array.from(word).map((ch, li) => {
        const letter = { ch, delay: `${t.toFixed(2)}s` };
        t += 0.075 + (((wi * 7 + li * 13) % 5) - 2) * 0.008;
        return letter;
      });
      t += 0.16;
      return letters;
    });
}

/**
 * Bandeau d'ouverture des pages du site, décliné du thème de l'accueil :
 * « Heureux ceux qui choisissent [ligne manuscrite] la joie ».
 *
 * À l'arrivée sur la page, le titre monte, « la joie » apparaît, un signe d'insertion se trace
 * sous « choisissent », puis la ligne manuscrite s'écrit lettre par lettre.
 * Le titre se lit en entier par les lecteurs d'écran ; sans JavaScript ou si l'utilisateur
 * préfère réduire les animations, tout est affiché d'emblée.
 */
@Component({
  selector: 'app-insert-hero',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RevealOnScroll],
  templateUrl: './insert-hero.html',
  styleUrl: './insert-hero.scss',
  host: { '[class]': '"ih ih--" + tone()' },
})
export class InsertHero {
  /** Petite ligne au-dessus du titre (catégorie de la page). */
  readonly eyebrow = input.required<string>();
  /** Ligne manuscrite insérée entre « choisissent » et « la joie ». */
  readonly insert = input.required<string>();
  readonly tone = input<InsertHeroTone>('amber');
  /** Aligne le texte à gauche pour laisser une illustration à droite. */
  readonly split = input(false);

  /** Le tracé commence une fois « la joie » apparue et le signe d'insertion dessiné. */
  protected readonly words = computed(() => handwritingLetters(this.insert(), 2.4));
  protected readonly rays = Array.from({ length: 24 }, (_, i) => i * 15);
}
