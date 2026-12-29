import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TuiButton, TuiIcon } from '@taiga-ui/core';
import { AuthService } from '../../core/auth.service';
import { ErrorJournalService } from '../../core/error-journal';
import { getAppVersion } from '../../core/runtime-config';
import {
  FEEDBACK_BODY_HINTS,
  FEEDBACK_KIND_LABELS,
  type FeedbackContextView,
  type FeedbackKind,
} from '../../models/models';
import { FeedbackApiService } from '../../services/api.services';
import { capturePage, captureScreen, screenCaptureAvailable } from './page-capture';

const BODY_MIN = 20;
const BODY_MAX = 4000;

/**
 * Panneau « Signaler ou suggérer ». Il s'ouvre ancré à droite, comme le bouton, et se déplace
 * ensuite comme lui : au doigt ou à la souris par sa poignée, au clavier avec les flèches
 * (Origine ramène le panneau à son bord).
 *
 * Le module n'est chargé qu'à l'ouverture : ce composant et la capture partent dans leur propre
 * morceau de code, la coque ne garde que le bouton et le journal des erreurs.
 */
@Component({
  selector: 'app-feedback-panel',
  standalone: true,
  imports: [RouterLink, TuiButton, TuiIcon],
  templateUrl: './feedback-panel.html',
  styleUrl: './feedback-panel.scss',
  host: {
    '(document:keydown.escape)': 'close()',
  },
})
export class FeedbackPanel {
  /** « app » : compte connecté. « public » : depuis la page de connexion, sans session. */
  readonly mode = input<'app' | 'public'>('app');
  readonly initialKind = input<FeedbackKind>('BUG');
  readonly closed = output<void>();

  private readonly api = inject(FeedbackApiService);
  private readonly auth = inject(AuthService);
  private readonly journal = inject(ErrorJournalService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly kinds: FeedbackKind[] = ['BUG', 'SUGGESTION', 'QUESTION'];
  protected readonly kindLabels = FEEDBACK_KIND_LABELS;
  protected readonly bodyMax = BODY_MAX;
  protected readonly bodyMin = BODY_MIN;
  protected readonly screenCapture = screenCaptureAvailable();

  protected readonly kind = signal<FeedbackKind>('BUG');
  protected readonly body = signal('');
  protected readonly email = signal('');
  protected readonly notify = signal(true);
  protected readonly website = signal('');
  protected readonly screenshot = signal<string | null>(null);
  protected readonly capturing = signal(false);
  protected readonly sending = signal(false);
  protected readonly error = signal('');
  protected readonly sent = signal<string | null>(null);
  protected readonly contextOpen = signal(false);
  protected readonly context = signal<FeedbackContextView>({});
  protected readonly hint = computed(() => FEEDBACK_BODY_HINTS[this.kind()]);
  protected readonly canSend = computed(
    () =>
      this.body().trim().length >= BODY_MIN &&
      (this.mode() === 'app' || this.email().trim().length > 0) &&
      !this.sending(),
  );

  /** Position libre du panneau ; nulle tant qu'il est ancré à droite. */
  protected readonly position = signal<{ x: number; y: number } | null>(null);
  protected readonly positionStyle = computed(() => {
    const spot = this.position();
    if (!spot) return {};
    return { left: `${spot.x}px`, top: `${spot.y}px`, right: 'auto', bottom: 'auto' };
  });

  private readonly bodyField = viewChild<ElementRef<HTMLTextAreaElement>>('bodyField');
  private drag: { id: number; dx: number; dy: number } | null = null;

  constructor() {
    this.kind.set(this.initialKind());
    this.email.set(this.auth.currentUser()?.email ?? '');
    effect(() => {
      // Une seule préparation par ouverture : contexte de la page et capture automatique.
      void this.prepare();
    });
  }

  private async prepare(): Promise<void> {
    const path = this.router.url.split(/[?#]/)[0];
    const shell = document.querySelector<HTMLElement>('.allegria-shell');
    const title = document.title.replace(/^Alegria 2027\s*-\s*/, '');
    this.context.set({
      routeTitle: title,
      browser: browserName(),
      platform: /Android|iPhone|iPad/i.test(navigator.userAgent) ? 'téléphone' : 'ordinateur',
      language: navigator.language,
      viewportWidth: window.innerWidth,
      mobile: window.innerWidth < 640,
      roles: this.auth.currentUser()?.roles ?? [],
      errors: this.journal.last(),
    });
    // Pages qui portent des données de santé ou de famille : le contenu n'est pas photographié.
    const sensitive = /^\/(dossiers-sanitaires|inscriptions-familles|familles|hebergement)/.test(path);
    if (!shell) return;
    this.capturing.set(true);
    try {
      const shot = await capturePage(shell, { maskContent: sensitive });
      this.screenshot.set(shot?.dataUrl ?? null);
    } finally {
      this.capturing.set(false);
    }
    this.bodyField()?.nativeElement.focus();
  }

  protected setKind(kind: FeedbackKind): void {
    this.kind.set(kind);
  }

  /** Vraie capture du navigateur, en plus de la capture automatique : sur ordinateur seulement. */
  protected async takeScreen(): Promise<void> {
    this.capturing.set(true);
    try {
      const shot = await captureScreen();
      if (shot) this.screenshot.set(shot.dataUrl);
      else this.error.set('Capture annulée ou refusée par le navigateur.');
    } finally {
      this.capturing.set(false);
    }
  }

  protected removeScreenshot(): void {
    this.screenshot.set(null);
  }

  protected contextSummary(): string {
    const context = this.context();
    const parts = [
      context.routeTitle || this.router.url.split(/[?#]/)[0],
      context.module,
      [context.browser, context.platform].filter(Boolean).join(', '),
      getAppVersion() ? `v${getAppVersion()}` : '',
      context.errors?.length ? `${context.errors.length} dernière(s) erreur(s)` : '',
    ].filter(Boolean);
    return parts.join(' · ');
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSend()) return;
    this.sending.set(true);
    this.error.set('');
    const payload = {
      kind: this.kind(),
      body: this.body().trim(),
      pagePath: this.router.url.split(/[?#]/)[0],
      appVersion: getAppVersion(),
      context: this.context(),
      replyEmail: this.email().trim() || undefined,
      notify: this.notify(),
      website: this.website(),
      screenshot: this.screenshot() ?? undefined,
    };
    const request = this.mode() === 'app' ? this.api.create(payload) : this.api.createPublic(payload);
    request.subscribe({
      next: (created) => {
        this.sending.set(false);
        this.sent.set(created.ref || 'envoyé');
      },
      error: (response: { status?: number; error?: { message?: string } }) => {
        this.sending.set(false);
        this.error.set(
          response?.status === 429
            ? 'Trop d’envois à l’instant. Réessayez dans un moment.'
            : (response?.error?.message ?? 'L’envoi n’a pas abouti. Réessayez.'),
        );
      },
    });
  }

  protected close(): void {
    this.closed.emit();
  }

  // ——— Déplacement ————————————————————————————————————————————————

  protected startDrag(event: PointerEvent): void {
    const target = event.target as HTMLElement;
    // Les boutons de la barre restent des boutons : on ne déplace que par la poignée.
    if (target.closest('button')) return;
    const box = this.host.nativeElement.querySelector('.fb-panel') as HTMLElement | null;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    this.drag = { id: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    this.position.set({ x: rect.left, y: rect.top });
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
    event.preventDefault();
  }

  protected moveDrag(event: PointerEvent): void {
    if (!this.drag || this.drag.id !== event.pointerId) return;
    const box = this.host.nativeElement.querySelector('.fb-panel') as HTMLElement | null;
    const width = box?.offsetWidth ?? 420;
    const height = box?.offsetHeight ?? 480;
    const x = Math.min(Math.max(0, event.clientX - this.drag.dx), window.innerWidth - width);
    const y = Math.min(Math.max(0, event.clientY - this.drag.dy), window.innerHeight - height);
    this.position.set({ x, y });
  }

  protected endDrag(event: PointerEvent): void {
    if (!this.drag || this.drag.id !== event.pointerId) return;
    this.drag = null;
    (event.target as HTMLElement).releasePointerCapture?.(event.pointerId);
  }

  /** Alternative clavier au glisser : flèches pour déplacer, Origine pour revenir au bord droit. */
  protected moveWithKeyboard(event: KeyboardEvent): void {
    const step = event.shiftKey ? 64 : 16;
    const box = this.host.nativeElement.querySelector('.fb-panel') as HTMLElement | null;
    if (!box) return;
    if (event.key === 'Home') {
      event.preventDefault();
      this.position.set(null);
      return;
    }
    const moves: Record<string, { x: number; y: number }> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    const rect = box.getBoundingClientRect();
    const x = Math.min(
      Math.max(0, rect.left + move.x),
      Math.max(0, window.innerWidth - box.offsetWidth),
    );
    const y = Math.min(
      Math.max(0, rect.top + move.y),
      Math.max(0, window.innerHeight - box.offsetHeight),
    );
    this.position.set({ x, y });
  }
}

/** Nom lisible du navigateur, sans dépendance : juste de quoi reconnaître un écran. */
function browserName(): string {
  const agent = navigator.userAgent;
  if (/Edg\//.test(agent)) return 'Edge';
  if (/Firefox\//.test(agent)) return 'Firefox';
  if (/Chrome\//.test(agent)) return 'Chrome';
  if (/Safari\//.test(agent)) return 'Safari';
  return 'Navigateur inconnu';
}
