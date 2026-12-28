import { ChangeDetectionStrategy, Component, computed, output, signal } from '@angular/core';
import { RevealOnScroll } from '../../shared/directives/reveal-on-scroll';

export interface HostCapacityValues {
  maxCapacity: number;
  maxUnder18: number;
  maxAnimators: number;
}

type CounterKey = keyof HostCapacityValues;

interface Counter {
  key: CounterKey;
  label: string;
  hint: string;
}

/** Nombre de lits dessinés au plus : au-delà, la maison affiche « + n ». */
export const MAX_DRAWN_BEDS = 12;

/**
 * Message d'erreur affiché quand un nombre dépasse la capacité totale :
 * reprend la règle et le texte du formulaire de proposition.
 */
export function capacityError(values: HostCapacityValues): string {
  return values.maxUnder18 > values.maxCapacity || values.maxAnimators > values.maxCapacity
    ? 'Ce nombre ne peut pas dépasser la capacité totale.'
    : '';
}

/**
 * Maison interactive : la famille règle les trois nombres demandés par le formulaire
 * et voit les lits se remplir. Elle peut ensuite reporter ces nombres dans le formulaire.
 */
@Component({
  selector: 'app-host-capacity',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RevealOnScroll],
  templateUrl: './host-capacity.html',
  styleUrl: './host-capacity.scss',
})
export class HostCapacity {
  /** Demande de reporter les nombres choisis dans le formulaire. */
  readonly applied = output<HostCapacityValues>();

  protected readonly values = signal<HostCapacityValues>({
    maxCapacity: 4,
    maxUnder18: 3,
    maxAnimators: 1,
  });

  protected readonly counters: Counter[] = [
    {
      key: 'maxCapacity',
      label: 'Capacité totale',
      hint: 'Toutes les personnes que vous pouvez héberger.',
    },
    {
      key: 'maxUnder18',
      label: 'Mineurs au maximum',
      hint: '0 si vous n’accueillez pas de mineurs.',
    },
    { key: 'maxAnimators', label: 'Animateurs au maximum', hint: 'Facultatif dans le formulaire.' },
  ];

  protected readonly error = computed(() => capacityError(this.values()));

  /** Lits dessinés : d'abord les mineurs, puis les animateurs, puis les places libres. */
  protected readonly beds = computed(() => {
    const v = this.values();
    const drawn = Math.min(v.maxCapacity, MAX_DRAWN_BEDS);
    const minors = Math.min(v.maxUnder18, drawn);
    const leaders = Math.min(v.maxAnimators, drawn - minors);
    return Array.from({ length: drawn }, (_, i) =>
      i < minors ? 'mineur' : i < minors + leaders ? 'animateur' : 'libre',
    );
  });

  protected readonly hiddenBeds = computed(() =>
    Math.max(0, this.values().maxCapacity - MAX_DRAWN_BEDS),
  );

  protected readonly summary = computed(() => {
    const v = this.values();
    const places = v.maxCapacity > 1 ? 'places' : 'place';
    return `${v.maxCapacity} ${places} au total : jusqu’à ${v.maxUnder18} mineur${v.maxUnder18 > 1 ? 's' : ''} et ${v.maxAnimators} animateur${v.maxAnimators > 1 ? 's' : ''}.`;
  });

  protected readonly applyMessage = signal('');

  step(key: CounterKey, delta: number): void {
    this.applyMessage.set('');
    this.values.update((v) => {
      const min = key === 'maxCapacity' ? 1 : 0;
      return { ...v, [key]: Math.max(min, Math.min(20, v[key] + delta)) };
    });
  }

  min(key: CounterKey): number {
    return key === 'maxCapacity' ? 1 : 0;
  }

  apply(): void {
    if (this.error()) return;
    this.applied.emit(this.values());
    this.applyMessage.set(
      'Nombres reportés dans le formulaire, à l’étape « Vos capacités d’accueil ».',
    );
  }
}
