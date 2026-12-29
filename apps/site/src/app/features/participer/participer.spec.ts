import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Participer, suggestedProfile } from './participer';

describe('suggestedProfile', () => {
  it('oriente un jeune vers son parcours et un adulte selon son souhait', () => {
    expect(suggestedProfile(null, null)).toBeNull();
    expect(suggestedProfile('jeune', null)).toBe('jeune');
    expect(suggestedProfile('adulte', null)).toBeNull();
    expect(suggestedProfile('adulte', 'heberger')).toBe('famille');
    expect(suggestedProfile('adulte', 'aider')).toBe('benevole');
  });
});

describe('Participer', () => {
  async function render() {
    await TestBed.configureTestingModule({
      imports: [Participer],
      providers: [provideRouter([])],
    }).compileComponents();
    const fixture = TestBed.createComponent(Participer);
    await fixture.whenStable();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  function choose(root: HTMLElement, label: string) {
    const option = Array.from(root.querySelectorAll('.pa-option')).find((o) =>
      o.textContent?.includes(label),
    );
    (option?.querySelector('input') as HTMLInputElement).click();
  }

  it('montre tous les parcours tant que rien n’est choisi', async () => {
    const { root } = await render();
    expect(root.querySelectorAll('.pa-profile').length).toBe(6);
    expect(root.querySelector('.pa-profile--dim')).toBeNull();
  });

  it('pose la seconde question à un adulte puis met en avant son parcours', async () => {
    const { fixture, root } = await render();
    choose(root, 'Non, je suis adulte');
    await fixture.whenStable();
    choose(root, 'Héberger des jeunes');
    await fixture.whenStable();
    const hit = root.querySelector('.pa-profile--hit');
    expect(hit?.querySelector('a')?.getAttribute('href')).toBe('/inscription/familles');
    expect(root.querySelectorAll('.pa-profile--dim').length).toBe(5);
    expect(root.querySelector('[role="status"]')?.textContent).toContain('Ton parcours');

    (root.querySelector('.pa-reset') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(root.querySelector('.pa-profile--hit')).toBeNull();
  });

  it('oriente directement un jeune', async () => {
    const { fixture, root } = await render();
    choose(root, 'Oui, j’ai entre 12 et 18 ans');
    await fixture.whenStable();
    expect(root.querySelector('.pa-profile--hit a')?.getAttribute('href')).toBe(
      '/inscription/jeunes',
    );
  });
});
