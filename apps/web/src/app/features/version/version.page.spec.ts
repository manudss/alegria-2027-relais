import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { STATUS_WIDGET_URL } from '@mej-allegria/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VersionPage } from './version.page';

describe('Page « Version servie »', () => {
  let resize: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    resize = vi.fn();
    (window as unknown as { iFrameResize?: unknown }).iFrameResize = resize;
    await TestBed.configureTestingModule({
      imports: [VersionPage],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        // Le pied de page porte maintenant un lien vers /version : sans routeur,
        // le rendu echoue sur ActivatedRoute.
        provideRouter([]),
      ],
    }).compileComponents();
  });

  afterEach(() => {
    delete (window as unknown as { iFrameResize?: unknown }).iFrameResize;
  });

  it('affiche le widget de statut sous les informations de livraison', async () => {
    const fixture = TestBed.createComponent(VersionPage);
    fixture.detectChanges();

    // Deux lectures : la page et son pied de page, qui affiche la même version.
    for (const request of TestBed.inject(HttpTestingController).match('/api/version')) {
      request.flush({
        number: '312',
        sha: 'abc123',
        builtAt: '2026-12-31T09:00:00.000Z',
        deployedAt: '2026-12-31T10:00:00.000Z',
        slot: 'bleu',
        environment: 'preprod',
      });
    }

    fixture.detectChanges();
    await fixture.whenStable();
    await Promise.resolve();

    const page = fixture.nativeElement as HTMLElement;
    const delivery = page.querySelector('dl');
    const frame = page.querySelector<HTMLIFrameElement>('iframe.htframe');

    expect(delivery).toBeTruthy();
    expect(frame).toBeTruthy();
    expect(frame?.getAttribute('src')).toBe(STATUS_WIDGET_URL);
    expect(frame?.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-popups');
    expect(frame?.getAttribute('title')).toContain('État des services');
    // Le pied de page de l'intranet suit le widget.
    expect(page.querySelector('app-status-footer')).toBeTruthy();
    // Le widget vient après les informations de livraison.
    expect(
      delivery!.compareDocumentPosition(frame!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('demande le redimensionnement du cadre, sans trace dans la console', async () => {
    const fixture = TestBed.createComponent(VersionPage);
    fixture.detectChanges();
    for (const request of TestBed.inject(HttpTestingController).match('/api/version')) {
      request.flush({
        number: null,
        sha: null,
        builtAt: null,
        deployedAt: null,
        slot: null,
        environment: 'preprod',
      });
    }
    fixture.detectChanges();
    await fixture.whenStable();
    await Promise.resolve();
    await Promise.resolve();

    expect(resize).toHaveBeenCalledWith({ log: false }, '.htframe');
  });
});
