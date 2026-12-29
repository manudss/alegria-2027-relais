import { describe, expect, it } from 'vitest';
import { captureDimensions } from './page-capture';

describe('Taille de la capture', () => {
  it('borne la largeur à celle de l’écran, même quand la page déborde', () => {
    // Cas réel : un tableau large gonfle scrollWidth à 1440 sur un téléphone de 390 px.
    // Sans cette borne, la copie se dessine en mise en page d'ordinateur.
    expect(
      captureDimensions({ scrollWidth: 1440, innerWidth: 390, scrollHeight: 2400, clientHeight: 844 }),
    ).toEqual({ width: 390, height: 2400 });
  });

  it('garde la largeur réelle quand le contenu est plus étroit que l’écran', () => {
    expect(
      captureDimensions({ scrollWidth: 320, innerWidth: 390, scrollHeight: 800, clientHeight: 844 }),
    ).toEqual({ width: 320, height: 800 });
  });

  it('sur ordinateur, prend la largeur de la fenêtre', () => {
    expect(
      captureDimensions({ scrollWidth: 1440, innerWidth: 1440, scrollHeight: 3000, clientHeight: 900 }),
    ).toEqual({ width: 1440, height: 3000 });
  });

  it('ne rend jamais une image vide', () => {
    expect(
      captureDimensions({ scrollWidth: 0, innerWidth: 0, scrollHeight: 0, clientHeight: 0 }),
    ).toEqual({ width: 1, height: 1 });
  });

  it('utilise la hauteur de défilement, pas celle de la fenêtre', () => {
    const size = captureDimensions({
      scrollWidth: 390,
      innerWidth: 390,
      scrollHeight: 5200,
      clientHeight: 844,
    });
    expect(size.height).toBe(5200);
  });
});
