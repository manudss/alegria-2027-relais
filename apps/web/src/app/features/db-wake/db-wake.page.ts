import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TuiButton } from '@taiga-ui/core';
import { DbWakeService } from '../../core/db-wake.service';

/**
 * Page d'attente servie quand la base Neon se réveille.
 *
 * Elle ne lit rien en base : elle sonde `/health` toutes les deux secondes et ramène
 * l'utilisateur sur la page qu'il demandait dès que la base répond.
 */
@Component({
  standalone: true,
  selector: 'app-db-wake-page',
  imports: [TuiButton],
  templateUrl: './db-wake.page.html',
  styleUrls: ['./db-wake.page.scss'],
})
export class DbWakePage implements OnInit, OnDestroy {
  private readonly db = inject(DbWakeService);
  private readonly router = inject(Router);
  private readonly returnUrl =
    inject(ActivatedRoute).snapshot.queryParamMap.get('retour') ?? '/accueil';
  private stopped = false;

  protected readonly attempts = this.db.attempts;

  ngOnInit(): void {
    void this.waitThenReturn();
  }

  ngOnDestroy(): void {
    this.stopped = true;
  }

  /** L'utilisateur ne veut pas attendre : on retente la page demandée tout de suite. */
  protected retryNow(): void {
    if (this.stopped) return;
    this.stopped = true;
    void this.router.navigateByUrl(this.returnUrl);
  }

  private async waitThenReturn(): Promise<void> {
    const awake = await this.db.waitUntilAwake({ shouldStop: () => this.stopped });
    if (awake && !this.stopped) {
      this.stopped = true;
      await this.router.navigateByUrl(this.returnUrl, { replaceUrl: true });
    }
  }
}
