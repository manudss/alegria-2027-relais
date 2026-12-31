import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ProtectedEmail } from './protected-email';

describe('adresse e-mail protegee', () => {
  it('n ecrit ni l adresse ni un mailto dans le rendu initial', async () => {
    await TestBed.configureTestingModule({ imports: [ProtectedEmail] }).compileComponents();
    const fixture = TestBed.createComponent(ProtectedEmail);
    fixture.componentRef.setInput('address', 'bienvenue@alegria2027.fr');
    fixture.detectChanges();

    const html = fixture.nativeElement.innerHTML;
    expect(html).not.toContain('bienvenue@alegria2027.fr');
    expect(html).not.toContain('mailto:');
  });

  it('affiche l adresse apres le montage, sans lien mailto avant le clic', async () => {
    await TestBed.configureTestingModule({ imports: [ProtectedEmail] }).compileComponents();
    const fixture = TestBed.createComponent(ProtectedEmail);
    fixture.componentRef.setInput('address', 'bienvenue@alegria2027.fr');
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();

    const link: HTMLAnchorElement | null = fixture.nativeElement.querySelector('a');
    expect(link?.textContent?.trim()).toBe('bienvenue@alegria2027.fr');
    expect(link?.getAttribute('href')).toBeNull();
  });
});
