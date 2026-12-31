import { inject, Injectable } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { formatPageTitle } from '@mej-allegria/shared';

/**
 * Un seul motif de titre pour l'appli mobile : le nom de la page, puis Alegria 2027,
 * puis Mobile. Les routes ne portent donc que le nom de la page, et le suffixe de
 * test vient du nom d'hote, pas de la construction.
 */
@Injectable({ providedIn: 'root' })
export class AlegriaTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const page = this.buildTitle(snapshot) ?? 'Accueil';
    this.title.setTitle(formatPageTitle(page, 'Mobile'));
  }
}
