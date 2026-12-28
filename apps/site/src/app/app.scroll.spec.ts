import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SCROLL_OPTIONS } from './app.config';
import { InscriptionFamilles } from './features/inscription-familles/inscription-familles';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

describe('Défilement entre les pages', () => {
  it('ouvre chaque nouvelle page en haut et défile jusqu’aux sections visées par un fragment', () => {
    expect(SCROLL_OPTIONS).toEqual({
      scrollPositionRestoration: 'enabled',
      anchorScrolling: 'enabled',
    });
  });
});

describe('Liens et images indépendants de l’adresse de base', () => {
  it('la page familles n’utilise ni chemin absolu d’image ni lien « #ancre » brut', async () => {
    await TestBed.configureTestingModule({
      imports: [InscriptionFamilles],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(InscriptionFamilles);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    for (const img of Array.from(root.querySelectorAll('img'))) {
      expect(img.getAttribute('src')?.startsWith('/')).toBe(false);
    }
    expect(root.querySelector('a[href^="#"]')).toBeNull();
    // Le lien direct d'une question garde la page courante et ajoute le fragment.
    expect(root.querySelector('.accordion__anchor-link')?.getAttribute('href')).toMatch(
      /^\/#familles-accueil-/,
    );
    expect(root.querySelector('a[href$="#proposer"]')).not.toBeNull();
  });
});
