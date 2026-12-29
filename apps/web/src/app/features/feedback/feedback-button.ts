import {
  Component,
  ComponentRef,
  ElementRef,
  EnvironmentInjector,
  ViewContainerRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import type { FeedbackPanel } from './feedback-panel';

/**
 * Le point d'entrée du module : un onglet vertical collé au bord droit, présent sur toutes les
 * pages de la coque. Il se déplace comme le panneau (au doigt, à la souris, ou au clavier avec
 * les flèches ; Origine le ramène au bord droit).
 *
 * Rien du panneau n'est chargé ici : le composant du formulaire et la capture partent dans leur
 * propre morceau de code, chargé au premier clic seulement.
 */
@Component({
  selector: 'app-feedback-button',
  standalone: true,
  templateUrl: './feedback-button.html',
  styleUrl: './feedback-button.scss',
})
export class FeedbackButton {
  private readonly view = inject(ViewContainerRef);
  private readonly injector = inject(EnvironmentInjector);
  private panel: ComponentRef<FeedbackPanel> | null = null;

  protected readonly open = signal(false);
  protected readonly position = signal<{ x: number; y: number } | null>(null);
  protected readonly buttonStyle = computed(() => {
    const spot = this.position();
    if (!spot) return {};
    return { left: `${spot.x}px`, top: `${spot.y}px`, right: 'auto', transform: 'none' };
  });

  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');
  private drag: { id: number; dx: number; dy: number; moved: boolean } | null = null;
  private ignoreClick = false;

  protected async toggle(): Promise<void> {
    if (this.ignoreClick) {
      this.ignoreClick = false;
      return;
    }
    if (this.open()) {
      this.close();
      return;
    }
    // Chargement à l'ouverture : c'est ici que le module arrive, pas avant.
    const { FeedbackPanel: Panel } = await import('./feedback-panel');
    const reference = this.view.createComponent(Panel, { environmentInjector: this.injector });
    reference.setInput('mode', 'app');
    reference.instance.closed.subscribe(() => this.close());
    this.panel = reference;
    this.open.set(true);
  }

  protected close(): void {
    this.panel?.destroy();
    this.panel = null;
    this.open.set(false);
    // Le focus revient au bouton : on ne le laisse pas tomber dans la page.
    this.trigger()?.nativeElement.focus();
  }

  protected startDrag(event: PointerEvent): void {
    const element = event.currentTarget as HTMLElement;
    const rect = element.getBoundingClientRect();
    this.drag = {
      id: event.pointerId,
      dx: event.clientX - rect.left,
      dy: event.clientY - rect.top,
      moved: false,
    };
    element.setPointerCapture?.(event.pointerId);
  }

  protected moveDrag(event: PointerEvent): void {
    if (!this.drag || this.drag.id !== event.pointerId) return;
    const element = event.currentTarget as HTMLElement;
    const x = Math.min(Math.max(0, event.clientX - this.drag.dx), window.innerWidth - element.offsetWidth);
    const y = Math.min(Math.max(0, event.clientY - this.drag.dy), window.innerHeight - element.offsetHeight);
    if (Math.abs(x - (this.position()?.x ?? x)) > 3 || Math.abs(y - (this.position()?.y ?? y)) > 3)
      this.drag.moved = true;
    this.position.set({ x, y });
  }

  protected endDrag(event: PointerEvent): void {
    if (!this.drag || this.drag.id !== event.pointerId) return;
    // Un glissement ne doit pas ouvrir le panneau : seul un vrai clic le fait.
    this.ignoreClick = this.drag.moved;
    this.drag = null;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
  }

  /** Alternative clavier : flèches pour déplacer, Origine pour revenir au bord droit. */
  protected moveWithKeyboard(event: KeyboardEvent): void {
    const element = event.currentTarget as HTMLElement;
    if (event.key === 'Home') {
      event.preventDefault();
      this.position.set(null);
      return;
    }
    const step = event.shiftKey ? 64 : 16;
    const moves: Record<string, { x: number; y: number }> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    const rect = element.getBoundingClientRect();
    this.position.set({
      x: Math.min(Math.max(0, rect.left + move.x), Math.max(0, window.innerWidth - element.offsetWidth)),
      y: Math.min(Math.max(0, rect.top + move.y), Math.max(0, window.innerHeight - element.offsetHeight)),
    });
  }
}
