import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { DbWakeService } from './db-wake.service';

/**
 * Avant d'entrer dans une zone qui lit la base, on vérifie qu'elle répond.
 *
 * Si elle ne répond pas, on envoie sur la page d'attente avec l'adresse demandée : elle
 * repollera et y ramènera l'utilisateur dès que la base est réveillée. La sonde est unique
 * et mise en cache par le service, donc plusieurs navigations simultanées ne la multiplient pas.
 */
export const dbAwakeGuard: CanActivateFn = async (_route, state): Promise<boolean | UrlTree> => {
  const db = inject(DbWakeService);
  const router = inject(Router);

  if (await db.probe()) return true;
  return router.parseUrl(`/attente?retour=${encodeURIComponent(state.url)}`);
};
