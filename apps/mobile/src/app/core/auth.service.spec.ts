import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';

describe('AuthService — frontière de déconnexion', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('purge les caches de données du service worker à la déconnexion', async () => {
    const deleted: string[] = [];
    vi.stubGlobal('caches', {
      keys: async () => [
        'ngsw:1:api-program:data:dynamic',
        'ngsw:1:api-public-program:data:dynamic',
        'ngsw:1:assets:content:cache',
      ],
      delete: async (key: string) => {
        deleted.push(key);
        return true;
      },
    });
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const auth = TestBed.inject(AuthService);
    localStorage.setItem('allegria_access_token', 'token');

    auth.logout(false);
    TestBed.inject(HttpTestingController).expectOne('/api/auth/logout').flush(null);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(localStorage.getItem('allegria_access_token')).toBeNull();
    expect(deleted).toEqual([
      'ngsw:1:api-program:data:dynamic',
      'ngsw:1:api-public-program:data:dynamic',
    ]);
  });

  it('does not accept a legacy token without a live session', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const auth = TestBed.inject(AuthService);
    const http = TestBed.inject(HttpTestingController);
    const rejected = vi.fn();
    auth.login({ email: 'fixture@example.invalid', password: 'fixture' }).subscribe({ error: rejected });
    http.expectOne('/api/auth/login').flush({ accessToken: 'legacy', user: { id: 1 } });
    const me = http.expectOne('/api/users/me');
    expect(me.request.headers.get('ngsw-bypass')).toBe('true');
    me.flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(rejected).toHaveBeenCalled();
    expect(auth.isAuthenticated()).toBe(false);
    expect(localStorage.getItem('allegria_access_token')).toBeNull();
  });

  it('ne casse pas la déconnexion sans service worker', () => {
    vi.stubGlobal('caches', undefined);
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const auth = TestBed.inject(AuthService);
    expect(() => auth.logout(false)).not.toThrow();
    TestBed.inject(HttpTestingController).expectOne('/api/auth/logout').flush(null);
    expect(localStorage.getItem('allegria_access_token')).toBeNull();
  });
});
