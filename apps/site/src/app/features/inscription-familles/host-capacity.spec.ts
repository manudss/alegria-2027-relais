import { TestBed } from '@angular/core/testing';
import { HostCapacity, MAX_ROOMS, houseCapacity, slotCount } from './host-capacity';

describe('calcul de la capacité', () => {
  it('remplit comme des étoiles et retire le dernier emplacement touché à nouveau', () => {
    expect(slotCount(0, 2)).toBe(3);
    expect(slotCount(3, 0)).toBe(1);
    expect(slotCount(3, 2)).toBe(2);
    expect(slotCount(1, 0)).toBe(0);
  });

  it('additionne les lits et les places au sol de chaque chambre', () => {
    expect(
      houseCapacity([
        { id: 1, beds: 2, floor: 0 },
        { id: 2, beds: 1, floor: 3 },
      ]),
    ).toBe(6);
  });
});

describe('HostCapacity', () => {
  async function render() {
    await TestBed.configureTestingModule({ imports: [HostCapacity] }).compileComponents();
    const fixture = TestBed.createComponent(HostCapacity);
    const emitted: number[] = [];
    fixture.componentInstance.applied.subscribe((v) => emitted.push(v));
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const click = async (label: string) => {
      (root.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement).click();
      await fixture.whenStable();
    };
    const total = () => root.querySelector('.hc__total strong')?.textContent;
    return { fixture, root, emitted, click, total };
  }

  it('commence avec une chambre et un lit', async () => {
    const { root, total } = await render();
    expect(root.querySelectorAll('.hc__room:not(.hc__room--add)').length).toBe(1);
    expect(root.querySelectorAll('.hc__slot--bed[aria-pressed="true"]').length).toBe(1);
    expect(root.querySelector('button[aria-label="Retirer la chambre 1"]')).toBeNull();
    expect(total()).toBe('1');
  });

  it('remplit les lits et les places au sol jusqu’à l’emplacement touché', async () => {
    const { root, click, total } = await render();
    await click('3 lits, chambre 1');
    await click('2 places au sol, chambre 1');
    expect(root.querySelectorAll('.hc__slot--bed.is-on').length).toBe(3);
    expect(root.querySelectorAll('.hc__slot--floor.is-on').length).toBe(2);
    expect(total()).toBe('5');
    await click('3 lits, chambre 1');
    expect(total()).toBe('4');
  });

  it('donne à chaque chambre ses propres valeurs, et permet d’en retirer une', async () => {
    const { fixture, root, click, total } = await render();
    (root.querySelector('.hc__add') as HTMLButtonElement).click();
    await fixture.whenStable();
    await click('4 places au sol, chambre 2');
    expect(total()).toBe('6');
    expect(root.querySelector('.hc__summary')?.textContent).toContain('2 chambres');
    await click('Retirer la chambre 1');
    expect(root.querySelectorAll('.hc__room:not(.hc__room--add)').length).toBe(1);
    expect(total()).toBe('5');
  });

  it(`limite la maison à ${MAX_ROOMS} chambres`, async () => {
    const { fixture, root } = await render();
    for (let i = 1; i < MAX_ROOMS; i++) {
      (root.querySelector('.hc__add') as HTMLButtonElement).click();
      await fixture.whenStable();
    }
    expect(root.querySelectorAll('.hc__room:not(.hc__room--add)').length).toBe(MAX_ROOMS);
    expect(root.querySelector('.hc__add')).toBeNull();
  });

  it('empêche de reporter une maison vide et reporte la capacité totale', async () => {
    const { root, click, emitted, total } = await render();
    await click('1 lit, chambre 1');
    expect(total()).toBe('0');
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('au moins un lit');
    (root.querySelector('.hc__apply button') as HTMLButtonElement).click();
    expect(emitted).toEqual([]);
    await click('2 lits, chambre 1');
    (root.querySelector('.hc__apply button') as HTMLButtonElement).click();
    expect(emitted).toEqual([2]);
  });
});
