import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { InsertHero, handwritingLetters } from './insert-hero';

@Component({
  imports: [InsertHero],
  template: `<app-insert-hero eyebrow="Bénévoles" insert="de donner leur temps dans" tone="ink"
    ><p>Contenu</p></app-insert-hero
  >`,
})
class Host {}

describe('handwritingLetters', () => {
  it('découpe la ligne en mots puis en lettres, dans l’ordre', () => {
    const words = handwritingLetters('de la joie', 1);
    expect(words.map((w) => w.map((l) => l.ch).join(''))).toEqual(['de', 'la', 'joie']);
    expect(words[0][0].delay).toBe('1.00s');
  });

  it('écrit chaque lettre après la précédente, avec une pause entre deux mots', () => {
    const delays = handwritingLetters('ab cd', 0)
      .flat()
      .map((l) => parseFloat(l.delay));
    for (let i = 1; i < delays.length; i++) expect(delays[i]).toBeGreaterThan(delays[i - 1]);
    const inWord = delays[1] - delays[0];
    const betweenWords = delays[2] - delays[1];
    expect(betweenWords).toBeGreaterThan(inWord + 0.1);
  });
});

describe('InsertHero', () => {
  async function render() {
    await TestBed.configureTestingModule({ imports: [Host] }).compileComponents();
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('donne un titre lisible en entier, la ligne manuscrite entre « choisissent » et « la joie »', async () => {
    const root = await render();
    const h1 = root.querySelector('h1') as HTMLElement;
    const clone = h1.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('[aria-hidden="true"]').forEach((el) => el.remove());
    expect(clone.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Heureux ceux qui choisissent de donner leur temps dans la joie',
    );
  });

  it('écrit la ligne manuscrite après l’apparition de « la joie »', async () => {
    const root = await render();
    const letters = Array.from(root.querySelectorAll<HTMLElement>('.ih__l'));
    expect(letters.map((l) => l.textContent).join('')).toBe('dedonnerleurtempsdans');
    expect(parseFloat(letters[0].style.animationDelay)).toBeGreaterThan(1.2);
  });

  it('applique la couleur demandée et projette le contenu', async () => {
    const root = await render();
    expect(root.querySelector('app-insert-hero')?.classList).toContain('ih--ink');
    expect(root.querySelector('.ih__content')?.textContent).toContain('Contenu');
  });
});
