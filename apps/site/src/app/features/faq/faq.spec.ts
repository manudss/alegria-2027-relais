import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Faq, filterFaq, normalizeText } from './faq';
import { faqCategories } from '../../core/content/faq.content';

describe('filtre de la FAQ', () => {
  it('cherche sans tenir compte des accents ni des majuscules', () => {
    expect(normalizeText('  Hébergement ')).toBe('hebergement');
    const found = filterFaq(faqCategories, null, 'HEBERGEMENT');
    expect(found.length).toBeGreaterThan(0);
  });

  it('ne garde que la catégorie choisie et retire les catégories vides', () => {
    expect(filterFaq(faqCategories, 'tarifs', '').map((c) => c.id)).toEqual(['tarifs']);
    expect(filterFaq(faqCategories, null, 'zzzz-introuvable')).toEqual([]);
  });
});

describe('Faq', () => {
  async function render() {
    await TestBed.configureTestingModule({
      imports: [Faq],
      providers: [provideRouter([])],
    }).compileComponents();
    const fixture = TestBed.createComponent(Faq);
    await fixture.whenStable();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  it('filtre par catégorie avec des boutons à état', async () => {
    const { fixture, root } = await render();
    expect(root.querySelectorAll('.fq-category').length).toBe(faqCategories.length);
    const chip = Array.from(root.querySelectorAll<HTMLButtonElement>('.fq-chip')).find(
      (b) => b.textContent?.trim() === 'Tarifs',
    ) as HTMLButtonElement;
    chip.click();
    await fixture.whenStable();
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelectorAll('.fq-category').length).toBe(1);
  });

  it('propose de tout réafficher quand la recherche ne trouve rien', async () => {
    const { fixture, root } = await render();
    const search = root.querySelector('input[type="search"]') as HTMLInputElement;
    search.value = 'zzzz-introuvable';
    search.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(root.querySelector('[role="status"]')?.textContent).toContain('0 question');
    (root.querySelector('.fq-empty button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(root.querySelectorAll('.fq-category').length).toBe(faqCategories.length);
  });
});
