import {
  Component,
  ComponentRef,
  EnvironmentInjector,
  ViewContainerRef,
  inject,
  signal,
} from '@angular/core';
import type { FeedbackPanel } from './feedback-panel';

/**
 * Le lien de la page de connexion : « Un problème pour vous connecter ? ». Personne ne peut
 * entrer quand la connexion échoue, ce formulaire est donc le seul moyen de le dire. Il n'y a
 * pas de compte : l'adresse de réponse est obligatoire, et l'envoi est plafonné par adresse.
 */
@Component({
  selector: 'app-public-feedback-link',
  standalone: true,
  template: `
    <button type="button" class="link" [attr.aria-expanded]="open()" (click)="toggle()">
      Un problème pour vous connecter ?
    </button>
  `,
  styles: [
    `
      .link {
        padding: 0;
        font: inherit;
        font-size: 0.875rem;
        color: var(--allegria-primary, #d52f57);
        background: none;
        border: 0;
        text-decoration: underline;
        cursor: pointer;
      }

      .link:focus-visible {
        outline: 2px solid var(--allegria-primary, #d52f57);
        outline-offset: 2px;
      }
    `,
  ],
})
export class PublicFeedbackLink {
  private readonly view = inject(ViewContainerRef);
  private readonly injector = inject(EnvironmentInjector);
  private panel: ComponentRef<FeedbackPanel> | null = null;
  protected readonly open = signal(false);

  protected async toggle(): Promise<void> {
    if (this.open()) {
      this.close();
      return;
    }
    const { FeedbackPanel: Panel } = await import('./feedback-panel');
    const reference = this.view.createComponent(Panel, { environmentInjector: this.injector });
    reference.setInput('mode', 'public');
    reference.instance.closed.subscribe(() => this.close());
    this.panel = reference;
    this.open.set(true);
  }

  private close(): void {
    this.panel?.destroy();
    this.panel = null;
    this.open.set(false);
  }
}
