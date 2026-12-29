import { ChangeDetectionStrategy, Component, computed, output, signal } from '@angular/core';
import { RevealOnScroll } from '../../shared/directives/reveal-on-scroll';

/** Une chambre : ses lits (une place couchée chacun) et ses places au sol en duvet. */
export interface HostRoom {
  id: number;
  beds: number;
  floor: number;
}

export type SlotKind = 'beds' | 'floor';

/** Emplacements proposés par chambre, pour les lits comme pour le sol. */
export const MAX_SLOTS = 6;
/** Chambres que l'on peut ajouter au plus. */
export const MAX_ROOMS = 8;
/** Surface au sol suffisante pour faire dormir un jeune. */
export const FLOOR_AREA_PER_YOUTH = 2;

/**
 * Comme une note en étoiles : toucher le n-ième emplacement en met n ;
 * toucher le dernier emplacement rempli le retire.
 */
export function slotCount(current: number, index: number): number {
  return current === index + 1 ? index : index + 1;
}

export function roomCapacity(room: HostRoom): number {
  return room.beds + room.floor;
}

export function houseCapacity(rooms: HostRoom[]): number {
  return rooms.reduce((total, room) => total + roomCapacity(room), 0);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

/** Jeunes encadrés par un animateur. */
export const YOUTHS_PER_ANIMATOR = 3;

/**
 * Animateurs à prévoir : au moins un, puis un pour trois jeunes. Chaque groupe de quatre places
 * réunit un animateur et trois jeunes.
 */
export function animatorsFor(capacity: number): number {
  return capacity < 1 ? 0 : Math.max(1, Math.ceil(capacity / (YOUTHS_PER_ANIMATOR + 1)));
}

/** Ce que le simulateur reporte dans le formulaire. */
export interface HostPlan {
  capacity: number;
  animators: number;
  youths: number;
  /** Une ligne par chambre puis le total, pour le champ Contraintes d'accueil. */
  lines: string[];
}

/** Lignes écrites par la maison dans les contraintes ; elles sont remplacées à chaque changement. */
const PLAN_LINE = /^Couchages? (chambre \d+|au total) :/;

export function describeRoom(room: HostRoom, number: number): string {
  const parts = [];
  if (room.beds) parts.push(plural(room.beds, 'lit'));
  if (room.floor)
    parts.push(`${plural(room.floor, 'place')} au sol (${room.floor * FLOOR_AREA_PER_YOUTH} m²)`);
  return `Couchage chambre ${number} : ${parts.length ? parts.join(', ') : 'aucune place'}`;
}

export function hostPlan(rooms: HostRoom[]): HostPlan {
  const capacity = houseCapacity(rooms);
  const animators = animatorsFor(capacity);
  const youths = capacity - animators;
  const lines = [
    ...rooms.map((room, i) => describeRoom(room, i + 1)),
    `Couchages au total : ${plural(capacity, 'place')}, dont ${plural(animators, 'animateur')} et ${plural(youths, 'jeune')}`,
  ];
  return { capacity, animators, youths, lines };
}

/**
 * Remplace les lignes de couchage dans les contraintes (une contrainte par ligne), sans toucher
 * aux contraintes écrites par la famille, qui restent en tête.
 */
export function mergeConstraints(constraints: string, lines: string[]): string {
  const own = constraints
    .split(/\r?\n/)
    .filter((line) => line.trim() && !PLAN_LINE.test(line.trim()));
  return [...own, ...lines].join('\n');
}

/**
 * Maison à remplir : la famille ajoute ses chambres une à une, puis, dans chaque chambre,
 * touche les lits et les places au sol comme des étoiles. La capacité totale se calcule
 * et peut être reportée dans le formulaire.
 */
@Component({
  selector: 'app-host-capacity',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RevealOnScroll],
  templateUrl: './host-capacity.html',
  styleUrl: './host-capacity.scss',
})
export class HostCapacity {
  /** Capacité, encadrement et détail des chambres, reportés à chaque changement. */
  readonly applied = output<HostPlan>();

  private nextId = 2;
  protected readonly rooms = signal<HostRoom[]>([{ id: 1, beds: 1, floor: 0 }]);
  protected readonly slots = Array.from({ length: MAX_SLOTS }, (_, i) => i);
  protected readonly maxRooms = MAX_ROOMS;
  protected readonly areaPerYouth = FLOOR_AREA_PER_YOUTH;

  protected readonly plan = computed(() => hostPlan(this.rooms()));
  protected readonly capacity = computed(() => this.plan().capacity);
  protected readonly summary = computed(() => {
    const rooms = this.rooms();
    const beds = rooms.reduce((n, r) => n + r.beds, 0);
    const floor = rooms.reduce((n, r) => n + r.floor, 0);
    return (
      `${plural(rooms.length, 'chambre')} : ${plural(beds, 'lit')} et ` +
      `${plural(floor, 'place')} au sol, soit ${plural(this.capacity(), 'place')} en tout.`
    );
  });

  /** Annonce de ce qui vient de changer et de la mise à jour du formulaire. */
  protected readonly liveMessage = signal('');

  protected slotLabel(kind: SlotKind, index: number, roomNumber: number): string {
    const what =
      kind === 'beds' ? plural(index + 1, 'lit') : plural(index + 1, 'place') + ' au sol';
    return `${what}, chambre ${roomNumber}`;
  }

  setSlots(roomId: number, kind: SlotKind, index: number): void {
    this.rooms.update((rooms) =>
      rooms.map((r) => (r.id === roomId ? { ...r, [kind]: slotCount(r[kind], index) } : r)),
    );
    this.report('');
  }

  addRoom(): void {
    if (this.rooms().length >= MAX_ROOMS) return;
    this.rooms.update((rooms) => [...rooms, { id: this.nextId++, beds: 1, floor: 0 }]);
    this.report(`Chambre ${this.rooms().length} ajoutée, avec un lit.`);
  }

  removeRoom(roomId: number): void {
    if (this.rooms().length <= 1) return;
    this.rooms.update((rooms) => rooms.filter((r) => r.id !== roomId));
    this.report('Chambre retirée.');
  }

  /** Reporte le plan dans le formulaire, sauf pour une maison vide. */
  private report(change: string): void {
    const plan = this.plan();
    if (plan.capacity < 1) {
      this.liveMessage.set(change);
      return;
    }
    this.applied.emit(plan);
    const update =
      `Formulaire mis à jour : ${plural(plan.capacity, 'place')}, ` +
      `${plural(plan.animators, 'animateur')}, ${plural(plan.youths, 'jeune')}.`;
    this.liveMessage.set(`${change} ${update}`.trim());
  }
}
