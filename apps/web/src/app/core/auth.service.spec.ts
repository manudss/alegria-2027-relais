import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';
import { AuthApiService } from '../services/api.services';

// Fixtures uniquement : aucun jeton, aucune session, aucun compte réel.
const user = { id: 42, email: 'fiction@example.invalid', roles: ['ADMIN'] } as never;

describe('AuthService : session par cookie, plus aucun jeton dans le navigateur', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  function setup(api: Partial<AuthApiService>) {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthApiService, useValue: api }],
    });
    return TestBed.inject(AuthService);
  }

  it('ne stocke rien dans le navigateur quand la session est réellement établie', () => {
    const auth = setup({ login: vi.fn(() => of({ user })) as never, getCurrentUser: vi.fn(() => of(user)) as never });
    let result: unknown;
    auth.login({ email: 'fiction@example.invalid', password: 'fixture' }).subscribe((value) => { result = value; });
    expect(result).toEqual(user);
    expect(localStorage.length).toBe(0);
    expect(auth.currentUser()).toEqual(user);
    expect(auth.isAuthenticated()).toBe(true);
  });

  it('ne se croit pas connecté si la session n’est pas utilisable (API sans profil ou version antérieure)', () => {
    // Réponse de l'ancienne API : un jeton, aucun cookie. Le front ne doit pas afficher « connecté ».
    const auth = setup({
      login: vi.fn(() => of({ accessToken: 'historique', tokenType: 'Bearer', user })) as never,
      getCurrentUser: vi.fn(() => throwError(() => new Error('401'))) as never,
    });
    let failed = false;
    auth.login({ email: 'fiction@example.invalid', password: 'fixture' }).subscribe({ error: () => { failed = true; } });
    expect(failed).toBe(true);
    expect(auth.currentUser()).toBeNull();
    expect(auth.isAuthenticated()).toBe(false);
    expect(localStorage.length).toBe(0);
  });

  it('restaure la session auprès du serveur, sans lire de jeton local', () => {
    const getCurrentUser = vi.fn(() => of(user));
    const auth = setup({ getCurrentUser: getCurrentUser as never });
    let restored: boolean | undefined;
    auth.restoreSession().subscribe((value) => { restored = value; });
    expect(getCurrentUser).toHaveBeenCalledTimes(1);
    expect(restored).toBe(true);
    expect(auth.currentUser()).toEqual(user);
  });

  it('efface l’état quand le serveur ne reconnaît pas la session', () => {
    const auth = setup({ getCurrentUser: vi.fn(() => throwError(() => new Error('401'))) as never });
    let restored: boolean | undefined;
    auth.restoreSession().subscribe((value) => { restored = value; });
    expect(restored).toBe(false);
    expect(auth.currentUser()).toBeNull();
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('ferme la session côté serveur avant d’oublier l’utilisateur', () => {
    const logout = vi.fn(() => of(undefined));
    const auth = setup({ login: vi.fn(() => of({ user })) as never, getCurrentUser: vi.fn(() => of(user)) as never, logout: logout as never });
    auth.login({ email: 'fiction@example.invalid', password: 'fixture' }).subscribe();
    auth.logout(false);
    expect(logout).toHaveBeenCalledTimes(1);
    expect(auth.currentUser()).toBeNull();
  });
});
