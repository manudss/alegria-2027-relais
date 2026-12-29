import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { FeedbackKind } from '../entities';
import { feedbackNotifyAddress, notifyFeedbackCreated, notifyFeedbackReply } from './feedback-mail';

const config = (values: Record<string, string | undefined> = {}) =>
  ({ get: (key: string, fallback?: unknown) => values[key] ?? fallback }) as unknown as ConfigService;

describe('Adresse de notification', () => {
  it('accepte une adresse simple et refuse le reste', () => {
    expect(feedbackNotifyAddress(config({ FEEDBACK_NOTIFY_EMAIL: 'equipe@example.test' }))).toBe(
      'equipe@example.test',
    );
    for (const value of ['', '   ', 'pas une adresse', 'a@b.c, d@e.fr', 'a@b.fr\r\nBcc: x@y.fr'])
      expect(feedbackNotifyAddress(config({ FEEDBACK_NOTIFY_EMAIL: value }))).toBeNull();
    expect(feedbackNotifyAddress(config({}))).toBeNull();
  });
});

describe('Notification de création', () => {
  it('ne fait rien sans adresse ni webhook configurés', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await notifyFeedbackCreated(config(), {
      ref: 'A12',
      kind: FeedbackKind.BUG,
      pagePath: '/benevoles',
      body: 'Le bouton Enregistrer ne répond plus sur la page Bénévoles',
      appVersion: '1.4.2',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('n’appelle pas un webhook qui n’est pas celui de Slack', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await notifyFeedbackCreated(
      config({ FEEDBACK_SLACK_WEBHOOK: 'https://exemple.test/pas-slack' }),
      {
        ref: 'A13',
        kind: FeedbackKind.SUGGESTION,
        pagePath: '/missions-benevoles',
        body: 'Pouvoir dupliquer une mission sur plusieurs jours',
        appVersion: '',
      },
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe('Notification de réponse', () => {
  it('ne prévient pas une personne qui n’a pas demandé à être tenue au courant', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await notifyFeedbackReply(
      config({ FEEDBACK_NOTIFY_EMAIL: 'equipe@example.test' }),
      {
        ref: 'A12',
        kind: FeedbackKind.BUG,
        reporterEmail: 'benevole@example.test',
        notifyReporter: false,
        reply: 'Corrigé dans la version du 30/12.',
      },
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('ne prévient pas une personne sans adresse', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await notifyFeedbackReply(config(), {
      ref: 'A12',
      kind: FeedbackKind.BUG,
      reporterEmail: '',
      notifyReporter: true,
      reply: 'Corrigé dans la version du 30/12.',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
