import { TestBed } from '@angular/core/testing';
import { Planning, matchesFilter } from './planning';

describe('matchesFilter', () => {
  it('garde tout sans filtre, et les temps communs pour chaque tranche', () => {
    expect(matchesFilter('TA', 'all')).toBe(true);
    expect(matchesFilter('Tous', 'ES')).toBe(true);
    expect(matchesFilter('ES', 'ES')).toBe(true);
    expect(matchesFilter('TA', 'ES')).toBe(false);
  });
});

describe('Planning', () => {
  async function render(filterable: boolean) {
    await TestBed.configureTestingModule({ imports: [Planning] }).compileComponents();
    const fixture = TestBed.createComponent(Planning);
    fixture.componentRef.setInput('filterable', filterable);
    await fixture.whenStable();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  it('n’affiche pas le filtre sur l’accueil', async () => {
    const { root } = await render(false);
    expect(root.querySelector('.planning__filter')).toBeNull();
  });

  it('met en avant les temps ES et pâlit les temps TA', async () => {
    const { fixture, root } = await render(true);
    expect(root.querySelector('.page__item--dim')).toBeNull();
    const es = root.querySelector('[data-filter="ES"] input') as HTMLInputElement;
    es.click();
    await fixture.whenStable();
    expect(root.querySelectorAll('.page__item--hit').length).toBeGreaterThan(0);
    expect(root.querySelectorAll('.page__item--dim').length).toBeGreaterThan(0);
  });
});
