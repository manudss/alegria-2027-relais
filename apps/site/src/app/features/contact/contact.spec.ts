import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Contact } from './contact';

describe('Contact', () => {
  async function render() {
    await TestBed.configureTestingModule({
      imports: [Contact],
      providers: [provideRouter([])],
    }).compileComponents();
    const fixture = TestBed.createComponent(Contact);
    await fixture.whenStable();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  it('oriente vers la bonne page selon le motif choisi', async () => {
    const { fixture, root } = await render();
    expect(root.querySelector('.ct-answer__card')).toBeNull();
    const motif = Array.from(root.querySelectorAll('.ct-motif')).find((m) =>
      m.textContent?.includes('famille d’accueil'),
    );
    (motif?.querySelector('input') as HTMLInputElement).click();
    await fixture.whenStable();
    const card = root.querySelector('.ct-answer__card') as HTMLElement;
    expect(card.textContent).toContain('Adresse à venir');
    expect(card.querySelector('a')?.getAttribute('href')).toBe('/inscription/familles');
  });

  it('garde les contacts officiels et le rappel sur les données personnelles', async () => {
    const { root } = await render();
    expect(root.textContent).toContain('Contacts officiels');
    expect(root.querySelector('a[href="/politique-confidentialite"]')).not.toBeNull();
  });
});
