import { ChangeDetectionStrategy, Component, DOCUMENT, inject, signal } from '@angular/core';
import { ViewportScroller } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router,
  RouterOutlet,
} from '@angular/router';
import { Header } from '../header/header';
import { Footer } from '../footer/footer';

/** Shell principal de l'application : skip link, header, contenu, footer. */
@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, Header, Footer],
  templateUrl: './shell.html',
})
export class Shell {
  /** Squelette affiché pendant le chargement d'une page (navigation lazy), sans bibliothèque. */
  protected readonly navigating = signal(false);

  private readonly document = inject(DOCUMENT);

  constructor() {
    // Les sections visées par un fragment ne doivent pas finir sous l'en-tête collant.
    inject(ViewportScroller).setOffset(() => [
      0,
      (this.document.querySelector('app-header')?.getBoundingClientRect().height ?? 0) + 16,
    ]);
    inject(Router)
      .events.pipe(takeUntilDestroyed())
      .subscribe((event) => {
        if (event instanceof NavigationStart) this.navigating.set(true);
        else if (
          event instanceof NavigationEnd ||
          event instanceof NavigationCancel ||
          event instanceof NavigationError
        )
          this.navigating.set(false);
      });
  }

  /**
   * Avec `<base href>`, un lien `href="#main-content"` mènerait à la racine du site :
   * on donne directement le focus au contenu de la page courante.
   */
  protected skipToContent(event: Event): void {
    event.preventDefault();
    const main = this.document.getElementById('main-content');
    main?.focus();
    main?.scrollIntoView();
  }
}
