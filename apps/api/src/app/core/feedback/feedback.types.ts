import { BadRequestException } from '@nestjs/common';
import type { FeedbackContext } from '../entities';
import { FeedbackKind, FeedbackStatus } from '../entities';

/** Bornes du formulaire : volontairement courtes, le contexte technique fait le reste. */
export const FEEDBACK_BODY_MIN = 20;
export const FEEDBACK_BODY_MAX = 4000;
export const FEEDBACK_PAGE_PATH_MAX = 512;
export const FEEDBACK_EMAIL_MAX = 320;
export const FEEDBACK_NAME_MAX = 200;
export const FEEDBACK_REPLY_MAX = 4000;
export const FEEDBACK_NOTE_MAX = 2000;

/** Plafonds d'envoi : par compte connecté, et par adresse pour la page de connexion. */
export const FEEDBACK_PER_ACCOUNT_PER_HOUR = 10;
export const FEEDBACK_PER_ADDRESS_PER_HOUR = 5;

export const FEEDBACK_KIND_LABELS: Record<FeedbackKind, string> = {
  BUG: 'Bug',
  SUGGESTION: 'Suggestion',
  QUESTION: 'Question',
};

/**
 * Libellé public du statut, adapté au type : un bug est « Corrigé », une suggestion « Retenu »,
 * une question « Répondu ». Le statut n'est jamais porté par la couleur seule.
 */
export const FEEDBACK_STATUS_LABELS: Record<FeedbackKind, Record<FeedbackStatus, string>> = {
  BUG: {
    NEW: 'Nouveau',
    IN_PROGRESS: 'En cours',
    FIXED: 'Corrigé',
    REJECTED: 'Refusé',
  },
  SUGGESTION: {
    NEW: 'À l’étude',
    IN_PROGRESS: 'En cours',
    FIXED: 'Retenu',
    REJECTED: 'Refusé',
  },
  QUESTION: {
    NEW: 'Nouveau',
    IN_PROGRESS: 'En cours',
    FIXED: 'Répondu',
    REJECTED: 'Refusé',
  },
};

export function feedbackStatusLabel(kind: FeedbackKind, status: FeedbackStatus): string {
  return FEEDBACK_STATUS_LABELS[kind]?.[status] ?? status;
}

/** Le message d'aide du champ change avec le type. */
export const FEEDBACK_BODY_HINTS: Record<FeedbackKind, string> = {
  BUG: 'Décrivez ce qui se passe, en une ou deux phrases.',
  SUGGESTION: 'Décrivez l’idée et ce qu’elle changerait, en une ou deux phrases.',
  QUESTION: 'Posez votre question, en une ou deux phrases.',
};

export function isFeedbackKind(value: unknown): value is FeedbackKind {
  return value === 'BUG' || value === 'SUGGESTION' || value === 'QUESTION';
}

export function isFeedbackStatus(value: unknown): value is FeedbackStatus {
  return (
    value === 'NEW' || value === 'IN_PROGRESS' || value === 'FIXED' || value === 'REJECTED'
  );
}

/** Adresse de réponse : forme simple et bornée, jamais une liste ni un en-tête. */
export function isReplyAddress(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= FEEDBACK_EMAIL_MAX &&
    !/[\s\r\n,;<>]/.test(value) &&
    /^[^@]+@[^@.]+\.[^@]+$/.test(value)
  );
}

/** Message obligatoire, borné après nettoyage : c'est le seul champ libre du formulaire. */
export function normalizeBody(raw: unknown): string {
  const body = typeof raw === 'string' ? raw.trim() : '';
  if (body.length < FEEDBACK_BODY_MIN)
    throw new BadRequestException(
      `Décrivez le problème ou l’idée en ${FEEDBACK_BODY_MIN} caractères minimum.`,
    );
  if (body.length > FEEDBACK_BODY_MAX)
    throw new BadRequestException(`Le message dépasse ${FEEDBACK_BODY_MAX} caractères.`);
  return body;
}

const CONTEXT_STRING_KEYS = [
  'routeTitle',
  'module',
  'scope',
  'browser',
  'platform',
  'language',
] as const;

/**
 * Contexte technique : seules les clés connues sont conservées, les textes sont bornés, et les
 * erreurs sont limitées aux trois dernières. Tout le reste est écarté — un corps de requête, une
 * donnée de participant ou un jeton ne peuvent donc pas entrer par ce chemin.
 */
export function sanitizeContext(raw: unknown): FeedbackContext {
  if (!raw || typeof raw !== 'object') return {};
  const input = raw as Record<string, unknown>;
  const context: FeedbackContext = {};
  for (const key of CONTEXT_STRING_KEYS) {
    const value = input[key];
    if (typeof value === 'string' && value.trim())
      context[key] = value.trim().slice(0, key === 'routeTitle' ? 200 : 64);
  }
  const roles = Array.isArray(input['roles'])
    ? input['roles'].filter((r): r is string => typeof r === 'string').slice(0, 20)
    : [];
  if (roles.length) context.roles = roles.map((r) => r.slice(0, 40));
  if (typeof input['viewportWidth'] === 'number' && Number.isFinite(input['viewportWidth']))
    context.viewportWidth = Math.max(0, Math.min(10000, Math.round(input['viewportWidth'])));
  if (typeof input['mobile'] === 'boolean') context.mobile = input['mobile'];
  if (Array.isArray(input['errors'])) {
    const errors = input['errors']
      .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
      .slice(0, 3)
      .map((e) => ({
        status: typeof e['status'] === 'number' ? Math.trunc(e['status']) : 0,
        url: typeof e['url'] === 'string' ? e['url'].slice(0, 300) : '',
        ...(typeof e['code'] === 'string' && e['code'].trim()
          ? { code: e['code'].trim().slice(0, 60) }
          : {}),
        at: typeof e['at'] === 'string' ? e['at'].slice(0, 40) : '',
      }))
      .filter((e) => e.status !== 0 || e.url);
    if (errors.length) context.errors = errors;
  }
  return context;
}

/** Chemin de page borné, sans paramètres de requête ni fragment (rien de personnel n'y entre). */
export function normalizePagePath(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().split(/[?#]/)[0].slice(0, FEEDBACK_PAGE_PATH_MAX);
}

export function normalizeAppVersion(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().slice(0, 64) : '';
}

export function normalizeName(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').slice(0, FEEDBACK_NAME_MAX) : '';
}

/** Création d'un signalement : la même forme pour un compte connecté et pour la page de connexion. */
export type CreateFeedbackInput = {
  kind: unknown;
  body: unknown;
  pagePath?: unknown;
  appVersion?: unknown;
  context?: unknown;
  replyEmail?: unknown;
  replyName?: unknown;
  notify?: unknown;
  /** Champ piège du formulaire public : rempli par un robot, il ne doit jamais être renseigné. */
  website?: unknown;
  /** Capture jointe, une seule : voir feedback-attachments.service.ts. */
  screenshot?: unknown;
};

export type FeedbackRow = {
  id: number;
  ref: string;
  kind: FeedbackKind;
  body: string;
  status: FeedbackStatus;
  statusLabel: string;
  pagePath: string;
  reporterName: string;
  reporterEmail: string;
  voteCount: number;
  hasScreenshot: boolean;
  adminReply: string | null;
  repliedAt: string | null;
  createdAt: string;
  mine: boolean;
  votedByMe: boolean;
};

export type FeedbackEventView = {
  type: string;
  fromStatus: FeedbackStatus | null;
  toStatus: FeedbackStatus | null;
  note: string | null;
  at: string;
  actor: string;
};

export type FeedbackDetail = FeedbackRow & {
  appVersion: string;
  context: FeedbackContext;
  events: FeedbackEventView[];
  screenshot: { filename: string; mimeType: string; byteSize: number } | null;
  notifyReporter: boolean;
};
