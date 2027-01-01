import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LAYOUT,
  FIRST_ACCESS_TEMPLATE,
  LAYOUT_TEMPLATE,
  MailTemplatesService,
} from './mail-templates.service';

type Row = { code: string; subject: string; body: string; updated_at: string };

/** Base en memoire : une table `mail_templates` suffit au service. */
const makeDb = (initial: Row[] = []) => {
  const store = new Map(initial.map((row) => [row.code, row]));
  const query = vi.fn((sql: string, params: unknown[] = []) => {
    const text = sql.replace(/\s+/g, ' ').trim();
    if (text.startsWith('SELECT code, subject, body, updated_at FROM mail_templates ORDER BY code')) {
      return Promise.resolve([...store.values()]);
    }
    if (text.startsWith('SELECT code, subject, body, updated_at FROM mail_templates WHERE code = $1')) {
      const row = store.get(String(params[0]));
      return Promise.resolve(row ? [row] : []);
    }
    if (text.startsWith('INSERT INTO mail_templates')) {
      store.set(String(params[0]), {
        code: String(params[0]),
        subject: String(params[1]),
        body: String(params[2]),
        updated_at: '2027-01-01T00:00:00.000Z',
      });
      return Promise.resolve([]);
    }
    if (text.startsWith('DELETE FROM mail_templates')) {
      store.delete(String(params[0]));
      return Promise.resolve([]);
    }
    throw new Error(`Requete inattendue : ${text}`);
  });
  return { query, store };
};

const makeService = (initial: Row[] = []) => {
  const db = makeDb(initial);
  return { service: new MailTemplatesService(db as never), db };
};

describe('MailTemplatesService', () => {
  it('sert les modeles d origine tant que rien n est enregistre', async () => {
    const { service } = makeService();
    const list = await service.list();
    expect(list.map((model) => model.code)).toEqual([FIRST_ACCESS_TEMPLATE, LAYOUT_TEMPLATE]);
    expect(list.every((model) => model.customized === false && model.updatedAt === null)).toBe(true);
    expect(list.find((model) => model.code === LAYOUT_TEMPLATE)?.body).toBe(DEFAULT_LAYOUT);
  });

  it('marque comme personnalise un modele enregistre', async () => {
    const { service } = makeService([
      { code: FIRST_ACCESS_TEMPLATE, subject: 'Sujet maison', body: '<p>Bonjour {{prenom}}</p>', updated_at: '2027-01-01T00:00:00.000Z' },
    ]);
    const list = await service.list();
    const model = list.find((item) => item.code === FIRST_ACCESS_TEMPLATE);
    expect(model?.customized).toBe(true);
    expect(model?.subject).toBe('Sujet maison');
  });

  it('refuse un modele inconnu', async () => {
    const { service } = makeService();
    await expect(service.read('inconnu')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.save('inconnu', 'Sujet valable', '<p>Corps suffisamment long.</p>')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.reset('inconnu')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuse un sujet sur plusieurs lignes ou trop court', async () => {
    const { service, db } = makeService();
    await expect(service.save(FIRST_ACCESS_TEMPLATE, 'Deux\nlignes', '<p>Corps suffisamment long.</p>'))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.save(FIRST_ACCESS_TEMPLATE, 'ok', '<p>Corps suffisamment long.</p>'))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(db.store.size).toBe(0);
  });

  it('refuse le HTML actif, dans le corps comme dans le sujet', async () => {
    const { service, db } = makeService();
    const body = '<p>Corps suffisamment long.</p><script>alert(1)</script>';
    await expect(service.save(FIRST_ACCESS_TEMPLATE, 'Sujet valable', body)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.save(FIRST_ACCESS_TEMPLATE, 'Sujet <iframe src=x>', '<p>Corps suffisamment long.</p>'))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(db.store.size).toBe(0);
  });

  it('exige {{body}} dans le layout global', async () => {
    const { service } = makeService();
    await expect(service.save(LAYOUT_TEMPLATE, 'Layout global', '<html><body>Sans emplacement</body></html>'))
      .rejects.toBeInstanceOf(BadRequestException);
    const saved = await service.save(LAYOUT_TEMPLATE, 'Layout global', '<html><body>{{body}}</body></html>');
    expect(saved.customized).toBe(true);
  });

  it('remplace les variables, laisse les inconnues et injecte le corps dans le layout', async () => {
    const { service } = makeService();
    const rendered = await service.render(FIRST_ACCESS_TEMPLATE, {
      prenom: 'Camille',
      nom: 'Durand',
      email: 'camille@example.org',
      lien: 'https://exemple.test/premiere-connexion?jeton=abc',
      expiration: '8 janvier 2027',
      organisation: 'Alegria 2027',
    });
    expect(rendered.subject).toBe('Votre accès à l’intranet Alegria');
    expect(rendered.body).toContain('Bonjour Camille');
    expect(rendered.body).toContain('https://exemple.test/premiere-connexion?jeton=abc');
    expect(rendered.body).toContain('8 janvier 2027');
    expect(rendered.body).not.toContain('{{prenom}}');
    expect(rendered.html).toContain(rendered.body);
    expect(rendered.html).not.toContain('{{body}}');
    expect(rendered.html).toContain('Alegria 2027');
  });

  it('laisse intacte une variable non fournie', async () => {
    const { service } = makeService();
    const rendered = await service.render(FIRST_ACCESS_TEMPLATE, { prenom: 'Camille' });
    expect(rendered.body).toContain('Bonjour Camille');
    expect(rendered.body).toContain('{{lien}}');
  });

  it('revient au modele d origine apres reset', async () => {
    const { service, db } = makeService();
    await service.save(FIRST_ACCESS_TEMPLATE, 'Sujet maison', '<p>Corps maison suffisamment long.</p>');
    expect(db.store.size).toBe(1);
    const after = await service.reset(FIRST_ACCESS_TEMPLATE);
    expect(after.customized).toBe(false);
    expect(after.subject).toBe('Votre accès à l’intranet Alegria');
    expect(db.store.size).toBe(0);
  });
});
