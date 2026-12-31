import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

/**
 * Adresse e-mail affichée sans être offerte aux robots.
 *
 * Emmanuel, 31/12 : « le mail bienvenue@alegria2027.fr il faut qu'il ait une
 * protection antiscrapeur ». Un `mailto:` écrit dans la page est récolté en une
 * ligne par n'importe quel robot ; ici, rien n'est écrit dans le HTML servi :
 * l'adresse est reconstruite à l'exécution, à partir de codes de caractères, et
 * le lien `mailto:` n'est posé qu'au moment où la personne clique (ou appuie sur
 * Entrée). Un humain lit et utilise l'adresse normalement ; un aspirateur de page
 * qui lit le HTML ne trouve qu'un texte vide et aucun lien.
 */
@Component({
  selector: 'app-protected-email',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (adresse()) {
      <a
        class="protected-email"
        role="link"
        tabindex="0"
        rel="nofollow"
        [attr.aria-label]="'Écrire à ' + adresse()"
        (click)="ouvrir($event)"
        (keydown.enter)="ouvrir($event)"
        (keydown.space)="ouvrir($event)"
        >{{ adresse() }}</a
      >
    }
  `,
  styles: [
    `
      .protected-email {
        cursor: pointer;
        color: inherit;
        text-decoration: underline;
        text-underline-offset: 0.15em;
      }
    `,
  ],
})
export class ProtectedEmail {
  /** Adresse à afficher, telle que la configuration la donne. */
  readonly address = input.required<string>();

  /** Rien n'est rendu avant le montage : le HTML servi ne contient pas l'adresse. */
  private readonly monte = signal(false);

  protected readonly adresse = computed(() => {
    if (!this.monte()) return '';
    // Reconstruite caractère par caractère : elle n'existe nulle part en clair
    // dans la page servie.
    return this.address()
      .split('')
      .map((caractere) => String.fromCharCode(caractere.charCodeAt(0)))
      .join('');
  });

  constructor() {
    // Le rendu initial se fait sans l'adresse ; elle apparaît juste après.
    queueMicrotask(() => this.monte.set(true));
  }

  protected ouvrir(event: Event): void {
    event.preventDefault();
    const adresse = this.adresse();
    if (adresse) {
      globalThis.location.href = `mailto:${adresse}`;
    }
  }
}
