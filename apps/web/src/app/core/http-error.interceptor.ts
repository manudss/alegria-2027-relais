import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, finalize, retry, throwError, timer } from 'rxjs';
import { AuthService } from './auth.service';
import { DbWakeService } from './db-wake.service';
import { ErrorJournalService } from './error-journal';
import { isApiRequest } from './runtime-config';

/** Combien de fois une requête attend le réveil de la base avant d'abandonner. */
const WAKE_RETRIES = 3;
/** Délai entre deux tentatives : la base met quelques secondes à sortir de veille. */
const WAKE_DELAY_MS = 1500;

function isDatabaseWake(error: HttpErrorResponse): boolean {
  if (error.status === 503) return true;
  // Caddy répond 502/504 quand l'API n'est pas encore prête à recevoir la requête.
  return error.status === 502 || error.status === 504;
}

export const httpErrorInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const db = inject(DbWakeService);
  const journal = inject(ErrorJournalService);

  // Une lecture peut être rejouée sans risque ; une écriture seulement quand la base n'a
  // manifestement pas été atteinte (503), jamais sur un 502/504 qui peut cacher un traitement.
  const retryable = (error: HttpErrorResponse): boolean =>
    isDatabaseWake(error) && (['GET', 'HEAD'].includes(req.method) || error.status === 503);

  return next(req).pipe(
    retry({
      count: WAKE_RETRIES,
      delay: (error: HttpErrorResponse, attempt: number) => {
        if (!retryable(error)) throw error;
        db.waking.set(true);
        return timer(WAKE_DELAY_MS * attempt);
      },
      resetOnSuccess: true,
    }),
    finalize(() => db.waking.set(false)),
    catchError((error: HttpErrorResponse): Observable<never> => {
      // Le module Signaler joint les trois dernières erreurs : statut, adresse, code. Rien
      // d'autre n'est conservé, et rien n'est envoyé tant que la personne ne signale pas.
      if (isApiRequest(req.url))
        journal.record({
          status: error.status,
          url: req.url,
          code:
            typeof error.error?.code === 'string'
              ? error.error.code.slice(0, 60)
              : typeof error.error?.message === 'string'
                ? error.error.message.slice(0, 60)
                : undefined,
          at: new Date().toISOString(),
        });
      // La base n'a pas répondu malgré les tentatives : on emmène sur la page d'attente,
      // qui continuera de sonder et ramènera ici. Les erreurs d'un écran déjà en attente
      // ne relancent rien, sinon la page se rechargerait en boucle.
      if (isDatabaseWake(error) && !router.url.startsWith('/attente'))
        void router.navigate(['/attente'], { queryParams: { retour: router.url } });
      if (error.status === 401 && !/(\/auth\/(login|logout)|\/users\/me)$/.test(req.url)) auth.sessionExpired();
      // Health circuit closed on this environment: the page explains it, no "Accès refusé".
      const healthClosed =
        error.status === 403 && String(error.error?.message ?? '').startsWith('Collecte sanitaire');
      if (error.status === 403 && !healthClosed)
        void router.navigate(['/unauthorized'], { queryParams: { from: router.url } });
      return throwError(() => error);
    }),
  );
};
