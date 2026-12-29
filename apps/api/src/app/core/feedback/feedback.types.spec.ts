import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { FeedbackKind, FeedbackStatus } from '../entities';
import {
  FEEDBACK_BODY_MAX,
  FEEDBACK_BODY_MIN,
  feedbackStatusLabel,
  isReplyAddress,
  normalizeBody,
  normalizePagePath,
  sanitizeContext,
} from './feedback.types';

describe('Libellés publics', () => {
  it('suit le type : corrigé pour un bug, retenu pour une suggestion, répondu pour une question', () => {
    expect(feedbackStatusLabel(FeedbackKind.BUG, FeedbackStatus.FIXED)).toBe('Corrigé');
    expect(feedbackStatusLabel(FeedbackKind.SUGGESTION, FeedbackStatus.FIXED)).toBe('Retenu');
    expect(feedbackStatusLabel(FeedbackKind.QUESTION, FeedbackStatus.FIXED)).toBe('Répondu');
  });

  it('nomme les états de départ selon le type et refuse pour tous', () => {
    expect(feedbackStatusLabel(FeedbackKind.BUG, FeedbackStatus.NEW)).toBe('Nouveau');
    expect(feedbackStatusLabel(FeedbackKind.SUGGESTION, FeedbackStatus.NEW)).toBe('À l’étude');
    expect(feedbackStatusLabel(FeedbackKind.QUESTION, FeedbackStatus.NEW)).toBe('Nouveau');
    for (const kind of Object.values(FeedbackKind))
      expect(feedbackStatusLabel(kind, FeedbackStatus.REJECTED)).toBe('Refusé');
  });
});

describe('Message du formulaire', () => {
  it('refuse un message trop court, en le disant', () => {
    expect(() => normalizeBody('  ça ne marche pas  ')).toThrow(BadRequestException);
    expect(() => normalizeBody(`${'a'.repeat(FEEDBACK_BODY_MIN - 1)}`)).toThrow(BadRequestException);
  });

  it('accepte et nettoie un message à la borne basse', () => {
    const body = ` ${'a'.repeat(FEEDBACK_BODY_MIN)} `;
    expect(normalizeBody(body)).toBe('a'.repeat(FEEDBACK_BODY_MIN));
  });

  it('refuse un message au-delà de la borne haute', () => {
    expect(() => normalizeBody('a'.repeat(FEEDBACK_BODY_MAX + 1))).toThrow(BadRequestException);
    expect(normalizeBody('a'.repeat(FEEDBACK_BODY_MAX))).toHaveLength(FEEDBACK_BODY_MAX);
  });

  it('refuse ce qui n’est pas du texte', () => {
    expect(() => normalizeBody(null)).toThrow(BadRequestException);
    expect(() => normalizeBody(42)).toThrow(BadRequestException);
  });
});

describe('Adresse de réponse', () => {
  it('accepte une adresse simple', () => {
    expect(isReplyAddress('benevole@example.test')).toBe(true);
  });

  it('refuse une liste, un en-tête ou une adresse vide', () => {
    for (const value of ['', 'a@b', 'a@b.c, d@e.fr', 'a@b.fr\r\nBcc: x@y.fr', 'pas une adresse'])
      expect(isReplyAddress(value)).toBe(false);
  });
});

describe('Contexte technique', () => {
  it('ne garde que les clés connues et borne les textes', () => {
    const context = sanitizeContext({
      routeTitle: 'Bénévoles',
      module: 'VOLUNTEER_DIRECTORY',
      browser: 'x'.repeat(200),
      // Rien de personnel ne doit passer par ce chemin.
      body: { participant: 'Camille Martin', token: 'secret' },
      authorization: 'Bearer secret',
    });
    expect(context.routeTitle).toBe('Bénévoles');
    expect(context.browser).toHaveLength(64);
    expect(Object.keys(context)).not.toContain('body');
    expect(JSON.stringify(context)).not.toContain('secret');
    expect(JSON.stringify(context)).not.toContain('Camille');
  });

  it('garde au plus trois erreurs, sans corps de requête', () => {
    const context = sanitizeContext({
      errors: [1, 2, 3, 4, 5].map((n) => ({
        status: 500 + n,
        url: `/api/volunteers/${n}`,
        code: 'INTERNAL',
        at: '2026-12-29T18:42:00Z',
        body: { secret: 'ne doit pas sortir' },
      })),
    });
    expect(context.errors).toHaveLength(3);
    expect(JSON.stringify(context)).not.toContain('ne doit pas sortir');
  });

  it('ignore un contexte absent ou d’un autre type', () => {
    expect(sanitizeContext(undefined)).toEqual({});
    expect(sanitizeContext('texte')).toEqual({});
  });
});

describe('Chemin de page', () => {
  it('retire les paramètres et le fragment, qui peuvent porter une donnée personnelle', () => {
    expect(normalizePagePath('/benevoles?email=a@b.fr#top')).toBe('/benevoles');
    expect(normalizePagePath('  /jour-j  ')).toBe('/jour-j');
    expect(normalizePagePath(undefined)).toBe('');
  });
});
