import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AddressMap, KEY_STEP, MapPoint, fullAddress } from './address-map';

const candidate = (label: string, latitude: number, longitude: number) => ({
  label,
  latitude,
  longitude,
  address: null,
  postalCode: null,
  city: null,
  country: null,
});

describe('fullAddress', () => {
  it('assemble adresse, code postal et ville', () => {
    expect(fullAddress(' 12 rue des Tilleuls ', '42000', 'Saint-Étienne')).toBe(
      '12 rue des Tilleuls, 42000 Saint-Étienne',
    );
    expect(fullAddress('', '', '')).toBe('');
  });
});

describe('AddressMap', () => {
  let http: HttpTestingController;

  async function render(address = '12 rue des Tilleuls') {
    await TestBed.configureTestingModule({
      imports: [AddressMap],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(AddressMap);
    // La carte Leaflet n'est pas chargée dans les tests : seule la logique est vérifiée.
    fixture.componentInstance.loadLeaflet = () => new Promise(() => undefined);
    fixture.componentRef.setInput('address', address);
    fixture.componentRef.setInput('postalCode', '42000');
    fixture.componentRef.setInput('city', 'Saint-Étienne');
    await fixture.whenStable();
    http = TestBed.inject(HttpTestingController);
    const points: (MapPoint | null)[] = [];
    fixture.componentInstance.point.subscribe((p) => points.push(p));
    return { fixture, root: fixture.nativeElement as HTMLElement, points };
  }

  afterEach(() => http?.verify());

  const locate = (root: HTMLElement) =>
    (root.querySelector('.am__btn') as HTMLButtonElement).click();

  it('ne cherche rien tant que l’adresse est vide', async () => {
    const { fixture, root } = await render('');
    fixture.componentRef.setInput('postalCode', '');
    fixture.componentRef.setInput('city', '');
    await fixture.whenStable();
    locate(root);
    await fixture.whenStable();
    expect(root.querySelector('[role="status"]')?.textContent).toContain('Renseignez d’abord');
  });

  it('situe l’adresse sur clic, place le repère et propose les autres résultats', async () => {
    const { fixture, root, points } = await render();
    locate(root);
    const req = http.expectOne('/api/public/geocode');
    expect(req.request.body).toEqual({ query: '12 rue des Tilleuls, 42000 Saint-Étienne' });
    req.flush([
      candidate('Rue des Tilleuls A', 45.1234567, 4.3),
      candidate('Rue des Tilleuls B', 45.2, 4.4),
    ]);
    await fixture.whenStable();
    expect(points.at(-1)).toEqual({ latitude: 45.123457, longitude: 4.3 });
    expect(root.querySelector('.am__coords')?.textContent).toContain('45.123457, 4.3');
    const choices = root.querySelectorAll<HTMLButtonElement>('.am__choices button');
    expect(choices.length).toBe(2);
    choices[1].click();
    await fixture.whenStable();
    expect(points.at(-1)).toEqual({ latitude: 45.2, longitude: 4.4 });
    expect(choices[1].getAttribute('aria-pressed')).toBe('true');
  });

  it('laisse placer le repère à la main si la recherche échoue, puis le retirer', async () => {
    const { fixture, root, points } = await render();
    locate(root);
    http
      .expectOne('/api/public/geocode')
      .flush('indisponible', { status: 502, statusText: 'Bad Gateway' });
    await fixture.whenStable();
    expect(root.querySelector('[role="status"]')?.textContent).toContain('touchez la carte');
    fixture.componentInstance.setPoint(45.44, 4.39);
    await fixture.whenStable();
    expect(points.at(-1)).toEqual({ latitude: 45.44, longitude: 4.39 });
    (root.querySelector('.am__clear') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(points.at(-1)).toBeNull();
  });

  it('déplace le repère d’environ 5 m avec les flèches du clavier', async () => {
    const { fixture, points } = await render();
    fixture.componentInstance.setPoint(45.44, 4.39);
    fixture.componentInstance.nudge(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    fixture.componentInstance.nudge(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(points.at(-1)).toEqual({ latitude: 45.44 + KEY_STEP, longitude: 4.39 + KEY_STEP });
  });
});
