import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  afterNextRender,
  effect,
  inject,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type * as Leaflet from 'leaflet';
import type { PublicGeocodeCandidate } from '@mej-allegria/shared';
import { RegistrationApiService } from '../../core/api/registration-api.service';

/** Point exact de l'hébergement. */
export interface MapPoint {
  latitude: number;
  longitude: number;
}

type LeafletModule = typeof Leaflet;

/** Centre de la carte avant toute recherche : Saint-Étienne. */
export const MAP_START: [number, number] = [45.439695, 4.387178];
/** Déplacement du repère par appui sur une flèche du clavier (environ 5 m). */
export const KEY_STEP = 0.00005;

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Adresse complète à chercher, à partir des trois champs du formulaire. */
export function fullAddress(address: string, postalCode: string, city: string): string {
  return [address.trim(), `${postalCode.trim()} ${city.trim()}`.trim()].filter(Boolean).join(', ');
}

/**
 * Petite carte du formulaire familles : un clic situe l'adresse saisie, puis la famille
 * ajuste le repère sur l'entrée exacte (glisser, toucher la carte ou flèches du clavier).
 * La recherche ne part que sur clic (règles d'usage de Nominatim). Sans recherche, ou si
 * le service est indisponible, le repère se place à la main.
 */
@Component({
  selector: 'app-address-map',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './address-map.html',
  styleUrl: './address-map.scss',
})
export class AddressMap implements OnDestroy {
  private readonly api = inject(RegistrationApiService);

  readonly address = input('');
  readonly postalCode = input('');
  readonly city = input('');
  readonly point = model<MapPoint | null>(null);

  protected readonly busy = signal(false);
  protected readonly message = signal('');
  protected readonly candidates = signal<PublicGeocodeCandidate[]>([]);
  protected readonly chosen = signal<string | null>(null);

  private readonly host = viewChild.required<ElementRef<HTMLDivElement>>('mapHost');
  private L: LeafletModule | null = null;
  private map: Leaflet.Map | null = null;
  private marker: Leaflet.Marker | null = null;

  /** Chargement de Leaflet, dans le navigateur seulement (remplaçable dans les tests). */
  loadLeaflet: () => Promise<LeafletModule> = async () => {
    const mod = (await import('leaflet')) as LeafletModule & { default?: LeafletModule };
    return mod.default ?? mod;
  };

  constructor() {
    afterNextRender(() => void this.initMap());
    effect(() => {
      this.point();
      this.syncMarker(false);
    });
  }

  private async initMap(): Promise<void> {
    const L = await this.loadLeaflet();
    const p = this.point();
    const map = L.map(this.host().nativeElement, {
      center: p ? [p.latitude, p.longitude] : MAP_START,
      zoom: p ? 17 : 12,
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    }).addTo(map);
    map.on('click', (e: Leaflet.LeafletMouseEvent) => this.setPoint(e.latlng.lat, e.latlng.lng));
    this.L = L;
    this.map = map;
    requestAnimationFrame(() => {
      map.invalidateSize({ animate: false });
      this.syncMarker(false);
    });
  }

  private syncMarker(pan: boolean): void {
    const { L, map } = this;
    if (!L || !map) return;
    const p = this.point();
    if (!p) {
      this.marker?.remove();
      this.marker = null;
      return;
    }
    const ll: Leaflet.LatLngTuple = [p.latitude, p.longitude];
    if (!this.marker) {
      const marker = L.marker(ll, {
        draggable: true,
        keyboard: true,
        title: 'Repère de l’hébergement : glissez-le, ou déplacez-le avec les flèches du clavier',
        icon: L.divIcon({
          className: 'am__pin',
          html: '<span></span>',
          iconSize: [28, 28],
          iconAnchor: [5, 28],
        }),
      }).addTo(map);
      marker.on('dragend', () => {
        const at = marker.getLatLng();
        this.setPoint(at.lat, at.lng);
      });
      marker.getElement()?.addEventListener('keydown', (e) => this.nudge(e));
      this.marker = marker;
    } else {
      this.marker.setLatLng(ll);
    }
    if (pan) map.setView(ll, Math.max(map.getZoom(), 17));
  }

  /** Flèches du clavier : déplacent le repère d'environ 5 m. */
  nudge(event: KeyboardEvent): void {
    const p = this.point();
    const move: Record<string, [number, number]> = {
      ArrowUp: [KEY_STEP, 0],
      ArrowDown: [-KEY_STEP, 0],
      ArrowLeft: [0, -KEY_STEP],
      ArrowRight: [0, KEY_STEP],
    };
    const delta = move[event.key];
    if (!p || !delta) return;
    event.preventDefault();
    this.setPoint(p.latitude + delta[0], p.longitude + delta[1]);
  }

  setPoint(latitude: number, longitude: number): void {
    this.point.set({ latitude: round(latitude), longitude: round(longitude) });
    this.message.set('Repère placé. Vous pouvez encore le déplacer.');
  }

  async locate(): Promise<void> {
    const query = fullAddress(this.address(), this.postalCode(), this.city());
    if (query.length < 6) {
      this.message.set('Renseignez d’abord l’adresse, le code postal et la ville.');
      return;
    }
    this.busy.set(true);
    this.message.set('Recherche de l’adresse…');
    this.candidates.set([]);
    try {
      const rows = await firstValueFrom(this.api.geocode(query));
      this.candidates.set(rows.slice(0, 5));
      if (rows.length) this.choose(rows[0]);
      else this.message.set('Adresse introuvable : touchez la carte pour placer le repère.');
    } catch {
      this.message.set('Recherche indisponible : touchez la carte pour placer le repère.');
    } finally {
      this.busy.set(false);
    }
  }

  choose(candidate: PublicGeocodeCandidate): void {
    this.chosen.set(candidate.label);
    this.point.set({ latitude: round(candidate.latitude), longitude: round(candidate.longitude) });
    this.syncMarker(true);
    this.message.set(
      `Repère placé sur « ${candidate.label} ». Déplacez-le sur l’entrée exacte si besoin.`,
    );
  }

  clear(): void {
    this.point.set(null);
    this.chosen.set(null);
    this.message.set('Repère retiré.');
  }

  ngOnDestroy(): void {
    this.map?.remove();
  }
}
