import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { STATUS_PAGE_URL } from '@mej-allegria/shared';

@Component({
  selector: 'app-public-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './public-shell.component.html',
  styleUrl: './public-shell.component.scss',
})
export class PublicShellComponent {
  /** Lien du pied de page vers l'état public des services. */
  readonly statusUrl = STATUS_PAGE_URL;
}
