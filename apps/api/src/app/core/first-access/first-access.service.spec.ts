import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendFirstAccessMail } from './first-access-mail';
import { FirstAccessService } from './first-access.service';

vi.mock('./first-access-mail', () => ({ sendFirstAccessMail: vi.fn() }));

// L'essai d'un modele construit son lien depuis l'adresse du site : on la fixe.
vi.mock('../auth/neon-auth', () => ({
  neonConfig: () => ({ origin: 'https://test-intranet.alegria2027.fr' }),
  NeonAuth: class {},
}));

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

type UserRow = { id: number; email: string; isActive: boolean; neon_auth_id: string | null };

type DbState = {
  users: UserRow[];
  tokens: Map<string, number>;
  issued: { userId: number; tokenHash: string; expiresAt: Date }[];
  deleted: number[];
};

/** Base en memoire : les quatre requetes du service, et rien d autre. */
const makeDb = (state: DbState) => {
  const query = vi.fn((sql: string, params: unknown[] = []) => {
    const text = sql.replace(/\s+/g, ' ').trim();
    if (text.startsWith('SELECT id, email, "isActive", neon_auth_id FROM public.users WHERE id = $1')) {
      return Promise.resolve(state.users.filter((user) => user.id === Number(params[0])));
    }
    if (text.startsWith('DELETE FROM first_access_tokens WHERE user_id = $1')) {
      state.deleted.push(Number(params[0]));
      for (const [hash, userId] of state.tokens) if (userId === Number(params[0])) state.tokens.delete(hash);
      return Promise.resolve([]);
    }
    if (text.startsWith('INSERT INTO first_access_tokens')) {
      const userId = Number(params[0]);
      const tokenHash = String(params[1]);
      state.tokens.set(tokenHash, userId);
      state.issued.push({ userId, tokenHash, expiresAt: params[2] as Date });
      return Promise.resolve([]);
    }
    if (text.startsWith('SELECT "firstName", "lastName" FROM volunteers WHERE user_id = $1')) {
      return Promise.resolve([{ firstName: 'Camille', lastName: 'Durand' }]);
    }
    if (text.startsWith('WITH consumed AS')) {
      const userId = state.tokens.get(String(params[0]));
      if (userId === undefined) return Promise.resolve([]);
      state.tokens.delete(String(params[0]));
      const user = state.users.find((row) => row.id === userId);
      return Promise.resolve(user && user.isActive
        ? [{ user_id: user.id, email: user.email, neon_auth_id: user.neon_auth_id }]
        : []);
    }
    throw new Error(`Requete inattendue : ${text}`);
  });
  return { query };
};

const makeService = (overrides: { users?: UserRow[] } = {}) => {
  const state: DbState = {
    users: overrides.users ?? [{ id: 7, email: 'camille@example.org', isActive: true, neon_auth_id: 'subject-1' }],
    tokens: new Map(),
    issued: [],
    deleted: [],
  };
  const db = makeDb(state);
  const admin = {
    changePassword: vi.fn().mockResolvedValue(undefined),
    setEmailVerified: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
  };
  const neon = {
    administrator: vi.fn().mockResolvedValue(admin),
    signIn: vi.fn().mockResolvedValue({ cookies: ['neon-auth.session_token=abc; Path=/; HttpOnly'] }),
  };
  const templates = {
    render: vi.fn().mockResolvedValue({ subject: 'Votre accès à l’intranet Alegria', html: '<p>lien</p>', body: 'lien' }),
  };
  const config = { get: vi.fn() };
  const service = new FirstAccessService(db as never, config as never, neon as never, templates as never);
  return { service, state, db, admin, neon, templates, config };
};

describe('FirstAccessService', () => {
  beforeEach(() => {
    vi.mocked(sendFirstAccessMail).mockReset();
    vi.mocked(sendFirstAccessMail).mockResolvedValue(undefined);
  });

  it('refuse un compte inconnu ou inactif', async () => {
    const inconnu = makeService({ users: [] });
    await expect(inconnu.service.sendForUser(7)).rejects.toBeInstanceOf(NotFoundException);

    const inactif = makeService({ users: [{ id: 7, email: 'camille@example.org', isActive: false, neon_auth_id: 'subject-1' }] });
    await expect(inactif.service.sendForUser(7)).rejects.toBeInstanceOf(NotFoundException);
    expect(vi.mocked(sendFirstAccessMail)).not.toHaveBeenCalled();
  });

  it('refuse un compte sans rattachement a la connexion actuelle', async () => {
    const { service } = makeService({ users: [{ id: 7, email: 'camille@example.org', isActive: true, neon_auth_id: null }] });
    await expect(service.sendForUser(7)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('emet un jeton a usage unique : la base ne garde que l empreinte', async () => {
    const { service, state, templates } = makeService();
    const result = await service.sendForUser(7, 'https://test-intranet.alegria2027.fr/');
    expect(result).toEqual({ sent: true });

    expect(state.deleted).toEqual([7]);
    expect(state.issued).toHaveLength(1);
    const [issued] = state.issued;
    expect(issued.userId).toBe(7);
    expect(issued.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    const jours = (issued.expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(jours).toBeGreaterThan(6.9);
    expect(jours).toBeLessThan(7.1);

    const variables = templates.render.mock.calls[0][1] as Record<string, string>;
    const token = new URL(variables.lien).searchParams.get('jeton') ?? '';
    expect(variables.lien.startsWith('https://test-intranet.alegria2027.fr/premiere-connexion?jeton=')).toBe(true);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(issued.tokenHash).toBe(sha256(token));
    expect(JSON.stringify(state.issued)).not.toContain(token);
    expect(variables.prenom).toBe('Camille');
    expect(variables.email).toBe('camille@example.org');

    expect(vi.mocked(sendFirstAccessMail)).toHaveBeenCalledTimes(1);
    const [, to, subject, html] = vi.mocked(sendFirstAccessMail).mock.calls[0];
    expect(to).toBe('camille@example.org');
    expect(subject).toBe('Votre accès à l’intranet Alegria');
    expect(html).toBe('<p>lien</p>');
  });

  it('n annule pas la validation quand le courriel ne part pas', async () => {
    vi.mocked(sendFirstAccessMail).mockRejectedValue(new Error('SMTP indisponible'));
    const { service, state } = makeService();
    const result = await service.sendForUser(7, 'https://exemple.test');
    expect(result.sent).toBe(false);
    expect(result.reason).toContain('SMTP');
    expect(state.issued).toHaveLength(1);
  });

  it('envoie un essai du modele demande, sans emettre de jeton', async () => {
    const { service, state, templates } = makeService();
    const result = await service.sendTest('layout', 'admin@example.org');
    expect(result).toEqual({ sent: true });

    // Le modele demande, pas un autre : l'apercu et l'essai doivent montrer la meme chose.
    expect(templates.render).toHaveBeenCalledTimes(1);
    expect(templates.render.mock.calls[0][0]).toBe('layout');
    const variables = templates.render.mock.calls[0][1] as Record<string, string>;
    expect(variables.email).toBe('admin@example.org');
    expect(variables.lien.startsWith('https://test-intranet.alegria2027.fr/premiere-connexion?jeton=')).toBe(true);

    // Aucun jeton emis, aucun lien reel invalide.
    expect(state.issued).toHaveLength(0);
    expect(state.deleted).toHaveLength(0);

    const [, to] = vi.mocked(sendFirstAccessMail).mock.calls[0];
    expect(to).toBe('admin@example.org');
  });

  it('dit qu un essai n est pas parti sans lever', async () => {
    vi.mocked(sendFirstAccessMail).mockRejectedValue(new Error('SMTP indisponible'));
    const { service } = makeService();
    const result = await service.sendTest('volunteer_first_access', 'admin@example.org');
    expect(result.sent).toBe(false);
    expect(result.reason).toContain('SMTP');
  });

  it('refuse un jeton mal forme ou un mot de passe hors bornes', async () => {
    const { service, admin } = makeService();
    await expect(service.complete('abc', 'motdepasse')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.complete('x'.repeat(43) + '!', 'motdepasse')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.complete('x'.repeat(43), 'court')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.complete('x'.repeat(43), 'y'.repeat(129))).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.complete(undefined, 'motdepasse')).rejects.toBeInstanceOf(BadRequestException);
    expect(admin.changePassword).not.toHaveBeenCalled();
  });

  it('refuse un jeton inconnu, deja utilise ou expire', async () => {
    const { service, admin } = makeService();
    await expect(service.complete('z'.repeat(43), 'motdepasse')).rejects.toBeInstanceOf(BadRequestException);
    expect(admin.changePassword).not.toHaveBeenCalled();
  });

  it('consomme le jeton, pose le mot de passe et valide l adresse', async () => {
    const { service, state, admin, neon, templates } = makeService();
    await service.sendForUser(7, 'https://exemple.test');
    const variables = templates.render.mock.calls[0][1] as Record<string, string>;
    const token = new URL(variables.lien).searchParams.get('jeton') ?? '';

    const cookies = await service.complete(token, 'motdepasse-solide');
    expect(cookies).toEqual(['neon-auth.session_token=abc; Path=/; HttpOnly']);
    expect(admin.changePassword).toHaveBeenCalledWith('subject-1', 'motdepasse-solide');
    expect(admin.setEmailVerified).toHaveBeenCalledWith('subject-1');
    expect(admin.close).toHaveBeenCalledTimes(1);
    expect(neon.signIn).toHaveBeenCalledWith('camille@example.org', 'motdepasse-solide');
    expect(state.tokens.size).toBe(0);

    await expect(service.complete(token, 'motdepasse-solide')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('ferme la connexion administrateur meme si le changement de mot de passe echoue', async () => {
    const { service, admin, templates } = makeService();
    await service.sendForUser(7, 'https://exemple.test');
    const variables = templates.render.mock.calls[0][1] as Record<string, string>;
    const token = new URL(variables.lien).searchParams.get('jeton') ?? '';
    admin.changePassword.mockRejectedValue(new Error('Neon indisponible'));
    await expect(service.complete(token, 'motdepasse-solide')).rejects.toThrow('Neon indisponible');
    expect(admin.close).toHaveBeenCalledTimes(1);
  });
});
