import { TestBed } from '@angular/core/testing';
import { DOSSIER_PAGES, DossierPages } from './dossier-pages';

describe('DossierPages', () => {
  async function render() {
    await TestBed.configureTestingModule({ imports: [DossierPages] }).compileComponents();
    const fixture = TestBed.createComponent(DossierPages);
    await fixture.whenStable();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  it('montre la première page et désactive « Page précédente »', async () => {
    const { root } = await render();
    expect(root.querySelector('.dp__name')?.textContent).toBe(DOSSIER_PAGES[0].title);
    expect(root.querySelector('[aria-current="step"]')?.textContent).toContain(
      DOSSIER_PAGES[0].title,
    );
    const prev = Array.from(root.querySelectorAll<HTMLButtonElement>('.dp__navbtn'))[0];
    expect(prev.disabled).toBe(true);
  });

  it('change de page par les onglets et par les boutons', async () => {
    const { fixture, root } = await render();
    const tabs = root.querySelectorAll<HTMLButtonElement>('.dp__tab');
    tabs[2].click();
    await fixture.whenStable();
    expect(root.querySelector('.dp__name')?.textContent).toBe(DOSSIER_PAGES[2].title);
    expect(tabs[2].getAttribute('aria-current')).toBe('step');
    (root.querySelector('.dp__navbtn--next') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(root.querySelector('.dp__count')?.textContent).toContain(
      `Page 4 sur ${DOSSIER_PAGES.length}`,
    );
  });

  it('rappelle que la page Santé seule reçoit les informations médicales', () => {
    const health = DOSSIER_PAGES.find((p) => p.note?.includes('jamais'));
    expect(health).toBeDefined();
  });
});
