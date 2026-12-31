import { inject, Injectable } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { formatPageTitle } from '@mej-allegria/shared';

/**
 * Un seul motif de titre pour l'intranet : le nom de la page, puis Alegria 2027,
 * puis Intranet, et « (test) » sur les hôtes de préproduction.
 *
 * La coquille connectée posait son propre titre, mais les pages publiques
 * (connexion, version servie) gardaient le titre brut de la route : « Connexion »
 * au lieu de « Connexion · Alegria 2027 · Intranet ». Une seule règle, ici, couvre
 * les deux.
 */
@Injectable({ providedIn: 'root' })
export class AlegriaTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const page = this.buildTitle(snapshot) ?? 'Accueil';
    this.title.setTitle(formatPageTitle(page, 'Intranet'));
  }
}
