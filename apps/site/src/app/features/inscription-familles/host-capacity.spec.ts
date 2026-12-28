import { TestBed } from '@angular/core/testing';
import { HostCapacity, floorPlaces, totalCapacity } from './host-capacity';

describe('calcul de la capacité', () => {
  it('compte un jeune par tranche entière de 2 m² au sol', () => {
    expect(floorPlaces(0)).toBe(0);
    expect(floorPlaces(3)).toBe(1);
    expect(floorPlaces(4)).toBe(2);
  });

  it('additionne les lits des chambres et les places au sol', () => {
    expect(totalCapacity({ rooms: 2, bedsPerRoom: 2, floorArea: 4 })).toBe(6);
    expect(totalCapacity({ rooms: 0, bedsPerRoom: 3, floorArea: 6 })).toBe(3);
  });
});

describe('HostCapacity', () => {
  async function render() {
    await TestBed.configureTestingModule({ imports: [HostCapacity] }).compileComponents();
    const fixture = TestBed.createComponent(HostCapacity);
    const emitted: number[] = [];
    fixture.componentInstance.applied.subscribe((v) => emitted.push(v));
    await fixture.whenStable();
    return { fixture, root: fixture.nativeElement as HTMLElement, emitted };
  }

  const click = (root: HTMLElement, label: string) =>
    (root.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement).click();
  const total = (root: HTMLElement) => root.querySelector('.hc__total strong')?.textContent;

  it('dessine les chambres, leurs lits et les places au sol', async () => {
    const { root } = await render();
    expect(root.querySelectorAll('.hc__room').length).toBe(2);
    expect(root.querySelectorAll('.hc__bed').length).toBe(4);
    expect(root.querySelectorAll('.hc__bag').length).toBe(2);
    expect(total(root)).toBe('6');
  });

  it('suit les boutons : une chambre de plus, un lit de plus, 2 m² de plus', async () => {
    const { fixture, root } = await render();
    click(root, 'Ajouter 1 : Chambres disponibles');
    click(root, 'Ajouter 1 : Lits par chambre');
    click(root, 'Ajouter 2 m² : Place au sol');
    await fixture.whenStable();
    // 3 chambres × 3 lits + 6 m² / 2
    expect(total(root)).toBe('12');
    expect(root.querySelector('.hc__summary')?.textContent).toContain('6 m²');
  });

  it('empêche de reporter une capacité nulle', async () => {
    const { fixture, root, emitted } = await render();
    for (let i = 0; i < 2; i++) click(root, 'Retirer 1 : Chambres disponibles');
    for (let i = 0; i < 2; i++) click(root, 'Retirer 2 m² : Place au sol');
    await fixture.whenStable();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('au moins une chambre');
    (root.querySelector('.hc__apply button') as HTMLButtonElement).click();
    expect(emitted).toEqual([]);
  });

  it('reporte la capacité totale', async () => {
    const { fixture, root, emitted } = await render();
    (root.querySelector('.hc__apply button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(emitted).toEqual([6]);
    expect(root.querySelector('[role="status"]')?.textContent).toContain('Capacité totale de 6');
  });
});
