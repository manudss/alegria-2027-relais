import { rgpdRoleGuard } from './features/rgpd/rgpd-role.guard';
import { Routes } from '@angular/router';
import { scanRoleGuard } from './features/scan/scan-role.guard';
import { authGuard } from './core/auth.guard';

export const appRoutes: Routes = [
  {
    path: 'login',
    loadComponent: () =>
      import('./features/auth/login').then((m) => m.LoginComponent),
    title: 'Connexion',
  },
  {
    path: 'public',
    loadComponent: () =>
      import('./features/public/public-shell/public-shell.component').then(
        (m) => m.PublicShellComponent,
      ),
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () =>
          import('./features/public/public-home/public-home').then((m) => m.PublicHomeComponent),
        title: 'Bienvenue',
      },
      {
        path: 'programme',
        loadComponent: () =>
          import('./features/public/public-program/public-program').then(
            (m) => m.PublicProgramComponent,
          ),
        title: 'Programme',
      },
      {
        path: 'infos',
        loadComponent: () =>
          import('./features/public/public-infos/public-infos').then((m) => m.PublicInfosComponent),
        title: 'Infos pratiques',
      },
    ],
  },
  {
    // Mode scan : hors du shell principal, écran dédié plein écran (badge
    // personnel posé à un poste). Garde d'authentification + rôle vérifié
    // côté client (SCANNER / BADGE_MANAGER / ADMIN) dans les composants.
    path: 'scan',
    canActivate: [authGuard],
    canActivateChild: [scanRoleGuard],
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./features/scan/scan-entry.component').then((m) => m.ScanEntryComponent),
        title: 'Mode scan',
      },
      {
        path: 'attribuer',
        loadComponent: () =>
          import('./features/scan/badge-assign.component').then((m) => m.BadgeAssignComponent),
        title: 'Attribuer un badge',
      },
      {
        path: ':pointId',
        loadComponent: () =>
          import('./features/scan/scanner.component').then((m) => m.ScannerComponent),
        title: 'Scanner',
      },

    ],
  },
  {
    path: '',
    loadComponent: () =>
      import('./shared/shell/shell.component').then((m) => m.ShellComponent),
    canActivate: [authGuard],
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () =>
          import('./features/home/home').then((m) => m.HomeComponent),
        title: 'Accueil',
      },
      {
        path: 'espace',
        loadComponent: () =>
          import('./features/my-space/my-space').then((m) => m.MySpaceComponent),
        title: 'Mon espace',
      },
      {
        path: 'espace/equipes',
        loadComponent: () =>
          import('./features/my-space/my-teams').then((m) => m.MyTeamsComponent),
        title: 'Mes équipes',
      },
      {
        path: 'espace/profil',
        loadComponent: () =>
          import('./features/my-space/my-profile').then((m) => m.MyProfileComponent),
        title: 'Mon profil',
      },
      {
        path: 'programme',
        loadComponent: () =>
          import('./features/program/program').then((m) => m.ProgramComponent),
        title: 'Programme',
      },
      {
        path: 'rgpd',
        canActivate: [rgpdRoleGuard],
        loadComponent: () =>
          import('./features/rgpd/rgpd-journal.page').then((m) => m.RgpdJournalPage),
        title: 'Traçabilité RGPD',
      },
      {
        path: 'infos',
        loadComponent: () =>
          import('./features/infos/infos-page').then((m) => m.InfosPageComponent),
        title: 'Infos pratiques',
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
