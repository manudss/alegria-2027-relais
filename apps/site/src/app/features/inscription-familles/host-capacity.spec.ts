import { TestBed } from '@angular/core/testing';
import { HostCapacity, HostCapacityValues, capacityError } from './host-capacity';

describe('capacityError', () => {
  it('signale un nombre de mineurs ou d’animateurs supérieur à la capacité', () => {
    expect(capacityError({ maxCapacity: 2, maxUnder18: 3, maxAnimators: 0 })).toContain(
      'capacité totale',
    );
    expect(capacityError({ maxCapacity: 2, maxUnder18: 0, maxAnimators: 3 })).toContain(
      'capacité totale',
    );
    expect(capacityError({ maxCapacity: 4, maxUnder18: 3, maxAnimators: 1 })).toBe('');
  });
});

describe('HostCapacity', () => {
  async function render() {
    await TestBed.configureTestingModule({ imports: [HostCapacity] }).compileComponents();
    const fixture = TestBed.createComponent(HostCapacity);
    const emitted: HostCapacityValues[] = [];
    fixture.componentInstance.applied.subscribe((v) => emitted.push(v));
    await fixture.whenStable();
    return { fixture, root: fixture.nativeElement as HTMLElement, emitted };
  }

  function click(root: HTMLElement, label: string) {
    (root.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement).click();
  }

  it('dessine un lit par place et suit les boutons', async () => {
    const { fixture, root } = await render();
    expect(root.querySelectorAll('.hc__bed').length).toBe(4);
    const values = () =>
      Array.from(root.querySelectorAll('output')).map((o) => o.textContent?.trim());
    expect(values()).toEqual(['4', '3', '1']);
    click(root, 'Ajouter une place : Capacité totale');
    await fixture.whenStable();
    expect(values()[0]).toBe('5');
    expect(root.querySelectorAll('.hc__bed').length).toBe(5);
  });

  it('affiche une alerte quand les mineurs dépassent la capacité et n’émet rien', async () => {
    const { fixture, root, emitted } = await render();
    click(root, 'Retirer une place : Capacité totale');
    click(root, 'Retirer une place : Capacité totale');
    await fixture.whenStable();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('capacité totale');
    (root.querySelector('.hc__apply button') as HTMLButtonElement).click();
    expect(emitted).toEqual([]);
  });

  it('reporte les nombres choisis', async () => {
    const { fixture, root, emitted } = await render();
    click(root, 'Ajouter une place : Animateurs au maximum');
    await fixture.whenStable();
    (root.querySelector('.hc__apply button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(emitted).toEqual([{ maxCapacity: 4, maxUnder18: 3, maxAnimators: 2 }]);
    expect(root.querySelector('[role="status"]')?.textContent).toContain('reportés');
  });
});
