import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RevealOnScroll } from '../../../../shared/directives/reveal-on-scroll';
import { cloudWords } from '../../../../core/content/rassemblement.content';
import { CloudWord } from '../../../../core/models/content.models';

const PALETTE = ['#E3314D', 'var(--j-text)', '#8A5A00', '#B8203A', '#3A5A78', '#7A1B2E'];
/** Framboise un peu plus foncée pour les petits mots : 4,5:1 sur le fond crème, même en mobile. */
const SMALL_RASPBERRY = '#D42C47';
const DARK_SAFE = ['#E3314D', 'var(--j-text)', '#EDA300', '#FF9AAB', '#9CC3E6', '#F07A8E'];

export interface StyledWord {
  word: string;
  /** Taille en rem, proportionnelle au poids du mot. */
  size: number;
  strong: boolean;
  color: string;
  darkColor: string;
  tilt: string;
  duration: string;
  delay: string;
  revealDelay: string;
}

/** Calcule la mise en forme de chaque mot du nuage à partir de son poids. */
export function styleWords(words: CloudWord[]): StyledWord[] {
  return words.map(({ word, weight }, i) => {
    const highlight = word === 'Espérance' ? 0 : word === 'Joie' || word === 'Choix' ? 2 : -1;
    const index = highlight >= 0 ? highlight : i % PALETTE.length;
    const strong = weight >= 3;
    return {
      word,
      size: Math.round(weight * 0.875 * 100) / 100,
      strong,
      color: index === 0 && !strong ? SMALL_RASPBERRY : PALETTE[index],
      darkColor: DARK_SAFE[index],
      tilt: `${((i % 5) - 2) * 0.8}deg`,
      duration: `${4 + (i % 4)}s`,
      delay: `-${((i % 7) * 0.6).toFixed(1)}s`,
      revealDelay: `${((i * 7) % 20) * 0.04}s`,
    };
  });
}

/** Nuage de mots issu de la préparation du rassemblement. */
@Component({
  selector: 'app-word-cloud',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RevealOnScroll],
  templateUrl: './word-cloud.html',
  styleUrl: './word-cloud.scss',
})
export class WordCloud {
  protected readonly words = styleWords(cloudWords);
}
