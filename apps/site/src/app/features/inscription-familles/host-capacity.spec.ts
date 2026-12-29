import { TestBed } from '@angular/core/testing';
import {
  HostCapacity,
  HostPlan,
  MAX_ROOMS,
  animatorsFor,
  hostPlan,
  houseCapacity,
  mergeConstraints,
  slotCount,
} from './host-capacity';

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

describe('encadrement et détail des chambres', () => {
  it('prévoit au moins un animateur, puis un pour trois jeunes', () => {
    expect(animatorsFor(0)).toBe(0);
    expect(animatorsFor(1)).toBe(1);
    expect(animatorsFor(4)).toBe(1);
    expect(animatorsFor(5)).toBe(2);
    expect(animatorsFor(8)).toBe(2);
    expect(animatorsFor(11)).toBe(3);
  });

  it('décrit chaque chambre et le total, une contrainte par ligne', () => {
    const plan = hostPlan([
      { id: 1, beds: 2, floor: 0 },
      { id: 2, beds: 1, floor: 3 },
    ]);
    expect(plan).toMatchObject({ capacity: 6, animators: 2, youths: 4 });
    expect(plan.lines).toEqual([
      'Couchage chambre 1 : 2 lits',
      'Couchage chambre 2 : 1 lit, 3 places au sol (6 m²)',
      'Couchages au total : 6 places, dont 2 animateurs et 4 jeunes',
    ]);
    expect(plan.lines.every((line) => line.length <= 255)).toBe(true);
  });

  it('remplace ses lignes dans les contraintes sans toucher à celles de la famille', () => {
    const first = hostPlan([{ id: 1, beds: 1, floor: 0 }]).lines;
    const second = hostPlan([{ id: 1, beds: 2, floor: 1 }]).lines;
    expect(mergeConstraints('', first)).toBe(first.join('\n'));
    const once = mergeConstraints('Sans ascenseur\n\nUn chat', first);
    expect(once).toBe(['Sans ascenseur', 'Un chat', ...first].join('\n'));
    expect(mergeConstraints(once, second)).toBe(
      ['Sans ascenseur', 'Un chat', ...second].join('\n'),
    );
  });
});

describe('HostCapacity', () => {
  async function render() {
    await TestBed.configureTestingModule({ imports: [HostCapacity] }).compileComponents();
    const fixture = TestBed.createComponent(HostCapacity);
    const emitted: HostPlan[] = [];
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

  it('reporte le plan à chaque changement, sauf pour une maison vide', async () => {
    const { root, click, emitted, total } = await render();
    expect(emitted).toEqual([]);
    await click('1 lit, chambre 1');
    expect(total()).toBe('0');
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('au moins un lit');
    expect(emitted).toEqual([]);
    await click('5 lits, chambre 1');
    expect(emitted.at(-1)).toMatchObject({ capacity: 5, animators: 2, youths: 3 });
    expect(root.querySelector('.hc__split')?.textContent).toContain('2');
    expect(root.querySelector('[role="status"]')?.textContent).toContain(
      'Formulaire mis à jour : 5 places, 2 animateurs, 3 jeunes.',
    );
  });
});
