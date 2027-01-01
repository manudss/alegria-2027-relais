import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TuiButton, TuiInput, TuiTextfield } from '@taiga-ui/core';

/**
 * Page « premiere connexion » : le benevole arrive du courriel avec un jeton,
 * choisit son mot de passe, et se retrouve connecte. Le jeton vient de l'adresse,
 * jamais d'un champ libre, et il est a usage unique.
 */
@Component({
  selector: 'app-first-access',
  standalone: true,
  imports: [FormsModule, TuiButton, TuiTextfield, TuiInput],
  template: `
    <main class="page">
      <section class="card">
        <img src="assets/logo-allegria.svg" alt="Alegria 2027" />
        <h1>Créez votre mot de passe</h1>
        <p class="sub">Il vous servira à vous connecter à l’intranet des bénévoles.</p>

        @if (!token()) {
          <p class="error" role="alert">Ce lien est incomplet. Ouvrez-le depuis le courriel que vous avez reçu.</p>
          <a tuiButton appearance="outline" href="/login">Retour à la connexion</a>
        } @else if (done()) {
          <p class="notice" role="status">Votre mot de passe est enregistré et votre adresse validée. Vous êtes connecté.</p>
          <a tuiButton appearance="primary" href="/accueil">Entrer dans l’intranet</a>
        } @else {
          <form (submit)="submit($event)" novalidate>
            <tui-textfield>
              <label tuiLabel for="password">Mot de passe</label>
              <input tuiInput id="password" type="password" autocomplete="new-password" maxlength="128"
                [value]="password()" (input)="password.set($any($event.target).value)" />
            </tui-textfield>
            <tui-textfield>
              <label tuiLabel for="confirm">Confirmer le mot de passe</label>
              <input tuiInput id="confirm" type="password" autocomplete="new-password" maxlength="128"
                [value]="confirm()" (input)="confirm.set($any($event.target).value)" />
            </tui-textfield>
            <p class="hint">Au moins 8 caractères. Évitez un mot de passe déjà utilisé ailleurs.</p>
            @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
            <button tuiButton appearance="primary" type="submit" [disabled]="busy()">
              {{ busy() ? 'Enregistrement…' : 'Enregistrer et entrer' }}
            </button>
          </form>
        }
      </section>
    </main>
  `,
  styles: [
    `.page{min-height:100dvh;display:grid;place-items:center;background:var(--appearance-bg);padding:1rem}`,
    `.card{width:min(100%,26rem);background:var(--appearance-surface);border-radius:1rem;padding:2rem;box-shadow:0 .5rem 2rem rgba(34,34,34,.14)}`,
    `.card img{width:10rem}`,
    `h1{margin:1.5rem 0 .25rem;color:var(--allegria-primary);font-size:1.5rem}`,
    `.sub{margin:0;color:var(--allegria-muted)}`,
    `form{display:grid;gap:.75rem;margin-top:1.5rem}`,
    `.hint{margin:0;font-size:.8rem;color:var(--allegria-muted)}`,
    `.error{color:var(--tui-status-negative);margin:0}`,
    `.notice{padding:.9rem 1rem;border-radius:.75rem;border:1px solid #cfe8d6;background:#f0f9f2;color:#245c37;font-size:.9rem}`,
    `a{margin-top:1rem;width:100%}`,
  ],
})
export class FirstAccessPage {
  private readonly route = inject(ActivatedRoute);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  readonly token = signal(this.route.snapshot.queryParamMap.get('jeton') ?? '');
  readonly password = signal('');
  readonly confirm = signal('');
  readonly busy = signal(false);
  readonly done = signal(false);
  readonly error = signal('');
  readonly ready = computed(() => this.password().length >= 8 && this.password() === this.confirm());

  submit(event: Event) {
    event.preventDefault();
    if (this.busy()) return;
    this.error.set('');
    if (this.password().length < 8) return this.error.set('Choisissez un mot de passe de 8 caractères minimum.');
    if (this.password() !== this.confirm()) return this.error.set('Les deux mots de passe ne correspondent pas.');
    this.busy.set(true);
    this.http.post('/api/auth/first-access', { jeton: this.token(), password: this.password() }).subscribe({
      next: () => { this.done.set(true); setTimeout(() => void this.router.navigateByUrl('/accueil'), 900); },
      error: ({ status }) => {
        this.busy.set(false);
        this.error.set(status === 400
          ? 'Ce lien n’est plus valable. Demandez-en un nouveau depuis la page de connexion.'
          : 'L’enregistrement est indisponible. Réessayez dans un instant.');
      },
    });
  }
}
