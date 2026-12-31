import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { STATUS_PAGE_URL } from '@mej-allegria/shared';
import { eventConfig } from '../../core/config/event.config';

@Component({
  selector: 'app-footer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  templateUrl: './footer.html',
  styleUrl: './footer.scss',
})
export class Footer {
  protected readonly event = eventConfig;
  protected readonly currentYear = new Date().getFullYear();
  /** Lien vers l'état public des services, dans la ligne de bas de page. */
  protected readonly statusUrl = STATUS_PAGE_URL;
}
