import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { InMemoryScrollingOptions, provideRouter, withInMemoryScrolling } from '@angular/router';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { appRoutes } from './app.routes';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';

/**
 * Défilement du routeur : chaque nouvelle page s'ouvre en haut (et le retour arrière retrouve
 * la position précédente) ; un lien avec fragment défile jusqu'à la section visée.
 */
export const SCROLL_OPTIONS: InMemoryScrollingOptions = {
  scrollPositionRestoration: 'enabled',
  anchorScrolling: 'enabled',
};

export const appConfig: ApplicationConfig = {
  providers: [
    provideClientHydration(withEventReplay()),
    provideBrowserGlobalErrorListeners(),
    provideRouter(appRoutes, withInMemoryScrolling(SCROLL_OPTIONS)),
    provideHttpClient(withFetch()),
  ],
};
