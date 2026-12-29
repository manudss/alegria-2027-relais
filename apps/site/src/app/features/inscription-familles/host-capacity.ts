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
  /** Capacité totale à reporter dans le formulaire. */
  readonly applied = output<number>();

  private nextId = 2;
  protected readonly rooms = signal<HostRoom[]>([{ id: 1, beds: 1, floor: 0 }]);
  protected readonly slots = Array.from({ length: MAX_SLOTS }, (_, i) => i);
  protected readonly maxRooms = MAX_ROOMS;
  protected readonly areaPerYouth = FLOOR_AREA_PER_YOUTH;

  protected readonly capacity = computed(() => houseCapacity(this.rooms()));
  protected readonly summary = computed(() => {
    const rooms = this.rooms();
    const beds = rooms.reduce((n, r) => n + r.beds, 0);
    const floor = rooms.reduce((n, r) => n + r.floor, 0);
    return (
      `${plural(rooms.length, 'chambre')} : ${plural(beds, 'lit')} et ` +
      `${plural(floor, 'place')} au sol, soit ${plural(this.capacity(), 'place')} en tout.`
    );
  });

  protected readonly applyMessage = signal('');
  protected readonly liveMessage = signal('');

  protected slotLabel(kind: SlotKind, index: number, roomNumber: number): string {
    const what =
      kind === 'beds' ? plural(index + 1, 'lit') : plural(index + 1, 'place') + ' au sol';
    return `${what}, chambre ${roomNumber}`;
  }

  setSlots(roomId: number, kind: SlotKind, index: number): void {
    this.applyMessage.set('');
    this.rooms.update((rooms) =>
      rooms.map((r) => (r.id === roomId ? { ...r, [kind]: slotCount(r[kind], index) } : r)),
    );
  }

  addRoom(): void {
    if (this.rooms().length >= MAX_ROOMS) return;
    this.applyMessage.set('');
    this.rooms.update((rooms) => [...rooms, { id: this.nextId++, beds: 1, floor: 0 }]);
    this.liveMessage.set(`Chambre ${this.rooms().length} ajoutée, avec un lit.`);
  }

  removeRoom(roomId: number): void {
    if (this.rooms().length <= 1) return;
    this.applyMessage.set('');
    this.rooms.update((rooms) => rooms.filter((r) => r.id !== roomId));
    this.liveMessage.set('Chambre retirée.');
  }

  apply(): void {
    if (this.capacity() < 1) return;
    this.applied.emit(this.capacity());
    this.applyMessage.set(
      `Capacité totale de ${this.capacity()} reportée dans le formulaire, à l’étape « Vos capacités d’accueil ».`,
    );
  }
}
