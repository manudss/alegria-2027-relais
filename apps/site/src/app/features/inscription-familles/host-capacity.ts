import { ChangeDetectionStrategy, Component, computed, output, signal } from '@angular/core';
import { RevealOnScroll } from '../../shared/directives/reveal-on-scroll';

/** Ce que la famille décrit de sa maison. */
export interface HostSpace {
  /** Chambres disponibles pour le rassemblement. */
  rooms: number;
  /** Lits (places couchées) dans chaque chambre. */
  bedsPerRoom: number;
  /** Surface au sol libre pour des jeunes en duvet, en m². */
  floorArea: number;
}

/** Surface au sol suffisante pour faire dormir un jeune. */
export const FLOOR_AREA_PER_YOUTH = 2;

/** Chambres dessinées au plus, et places au sol dessinées au plus : au-delà, « + n ». */
export const MAX_DRAWN_ROOMS = 6;
export const MAX_DRAWN_FLOOR = 10;

/** Places au sol : un jeune pour chaque tranche entière de 2 m². */
export function floorPlaces(floorArea: number): number {
  return Math.floor(Math.max(0, floorArea) / FLOOR_AREA_PER_YOUTH);
}

/** Capacité totale : les lits des chambres, plus les places au sol. */
export function totalCapacity(space: HostSpace): number {
  return space.rooms * space.bedsPerRoom + floorPlaces(space.floorArea);
}

type SpaceKey = keyof HostSpace;

interface Counter {
  key: SpaceKey;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  unit: string;
}

/**
 * Simulateur de capacité : la famille indique ses chambres, les lits par chambre et la place
 * au sol (2 m² par jeune en duvet), voit la maison se remplir, puis reporte la capacité
 * totale dans le formulaire.
 */
@Component({
  selector: 'app-host-capacity',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RevealOnScroll],
  templateUrl: './host-capacity.html',
  styleUrl: './host-capacity.scss',
})
export class HostCapacity {
  /** Capacité totale à reporter dans le formulaire. */
  readonly applied = output<number>();

  protected readonly space = signal<HostSpace>({ rooms: 2, bedsPerRoom: 2, floorArea: 4 });

  protected readonly counters: Counter[] = [
    {
      key: 'rooms',
      label: 'Chambres disponibles',
      hint: 'Les chambres que vous pouvez libérer pour les quatre nuits.',
      min: 0,
      max: 10,
      step: 1,
      unit: '',
    },
    {
      key: 'bedsPerRoom',
      label: 'Lits par chambre',
      hint: 'Une place couchée par personne : un lit double compte pour deux.',
      min: 1,
      max: 6,
      step: 1,
      unit: '',
    },
    {
      key: 'floorArea',
      label: 'Place au sol',
      hint: 'Salon, bureau, mezzanine… 2 m² suffisent pour un jeune en duvet.',
      min: 0,
      max: 60,
      step: FLOOR_AREA_PER_YOUTH,
      unit: ' m²',
    },
  ];

  protected readonly floor = computed(() => floorPlaces(this.space().floorArea));
  protected readonly capacity = computed(() => totalCapacity(this.space()));

  /** Chambres dessinées, chacune avec ses lits. */
  protected readonly drawnRooms = computed(() => {
    const { rooms, bedsPerRoom } = this.space();
    return Array.from({ length: Math.min(rooms, MAX_DRAWN_ROOMS) }, () =>
      Array.from({ length: bedsPerRoom }, (_, i) => i),
    );
  });
  protected readonly hiddenRooms = computed(() =>
    Math.max(0, this.space().rooms - MAX_DRAWN_ROOMS),
  );
  protected readonly drawnFloor = computed(() =>
    Array.from({ length: Math.min(this.floor(), MAX_DRAWN_FLOOR) }, (_, i) => i),
  );
  protected readonly hiddenFloor = computed(() => Math.max(0, this.floor() - MAX_DRAWN_FLOOR));

  protected readonly summary = computed(() => {
    const { rooms, bedsPerRoom, floorArea } = this.space();
    const beds = rooms * bedsPerRoom;
    const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`;
    return (
      `${plural(rooms, 'chambre')} × ${plural(bedsPerRoom, 'lit')} = ${plural(beds, 'lit')}, ` +
      `plus ${plural(this.floor(), 'place')} au sol (${floorArea} m²) : ` +
      `${plural(this.capacity(), 'place')} en tout.`
    );
  });

  protected readonly applyMessage = signal('');

  step(key: SpaceKey, direction: 1 | -1): void {
    const counter = this.counters.find((c) => c.key === key);
    if (!counter) return;
    this.applyMessage.set('');
    this.space.update((s) => ({
      ...s,
      [key]: Math.max(counter.min, Math.min(counter.max, s[key] + direction * counter.step)),
    }));
  }

  apply(): void {
    if (this.capacity() < 1) return;
    this.applied.emit(this.capacity());
    this.applyMessage.set(
      `Capacité totale de ${this.capacity()} reportée dans le formulaire, à l’étape « Vos capacités d’accueil ».`,
    );
  }
}
