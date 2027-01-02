import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';
import {
  familyMailSettings,
  mailRecipientAllowed,
} from '../family-registration/family-mail';
import type { FeedbackKind } from '../entities';

const logger = new Logger('FeedbackMail');

/** Adresse qui reçoit les nouveaux signalements. Absente : aucune notification, rien ne casse. */
export function feedbackNotifyAddress(config: Pick<ConfigService, 'get'>): string | null {
  const raw = config.get<string>('FEEDBACK_NOTIFY_EMAIL');
  const value = (raw ?? '').trim();
  if (!value || value.length > 320 || /[\s\r\n,;<>]/.test(value)) return null;
  if (!/^[^@]+@[^@.]+\.[^@]+$/.test(value)) return null;
  return value;
}

const KIND_LABEL: Record<FeedbackKind, string> = {
  BUG: 'Bug',
  SUGGESTION: 'Suggestion',
  QUESTION: 'Question',
};

/**
 * Les notifications ne doivent jamais faire perdre un signalement : un envoi qui échoue est
 * journalisé en une ligne (sans adresse ni contenu) et la création continue.
 */
async function send(config: ConfigService, to: string, subject: string, text: string) {
  if (!mailRecipientAllowed(config, to)) {
    logger.log('Notification non envoyée : destinataire hors de la liste autorisée de cet environnement.');
    return;
  }
  try {
    const settings = familyMailSettings(config);
    if (settings.provider === 'resend') {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: {
          Authorization: `Bearer ${settings.key}`,
          'Content-Type': 'application/json',
          'User-Agent': 'Alegria/1.0',
        },
        body: JSON.stringify({ from: settings.from, to: [to], subject, text }),
      });
      if (!response.ok) throw new Error('provider rejected request');
      return;
    }
    await createTransport({
      host: config.get<string>('FAMILY_SMTP_HOST'),
      port: Number(config.get('FAMILY_SMTP_PORT', 587)),
      secure: config.get('FAMILY_SMTP_SECURE') === 'true',
      requireTLS: config.get<string>('FAMILY_SMTP_REQUIRE_TLS', 'true') !== 'false',
    ignoreTLS: config.get<string>('FAMILY_SMTP_IGNORE_TLS', 'false') === 'true',
      auth: config.get('FAMILY_SMTP_USER')
        ? { user: config.get('FAMILY_SMTP_USER'), pass: config.get('FAMILY_SMTP_PASSWORD') }
        : undefined,
      connectionTimeout: 10000,
    }).sendMail({ from: settings.from, to, subject, text });
  } catch {
    logger.warn('Notification de signalement non envoyée (transport indisponible).');
  }
}

/** Nouveau signalement : un message à l'équipe, avec la page et la référence. */
export async function notifyFeedbackCreated(
  config: ConfigService,
  report: { ref: string; kind: FeedbackKind; pagePath: string; body: string; appVersion: string },
): Promise<void> {
  const to = feedbackNotifyAddress(config);
  const webhook = config.get<string>('FEEDBACK_SLACK_WEBHOOK');
  const line = `[Signalement ${report.ref}] ${KIND_LABEL[report.kind]} — ${report.pagePath || 'page inconnue'}`;
  if (to) {
    await send(
      config,
      to,
      line,
      [
        `${line}`,
        '',
        report.body,
        '',
        `Version : ${report.appVersion || 'inconnue'}`,
        'Le détail, le contexte technique et la capture sont dans Suivi des signalements.',
      ].join('\n'),
    );
  }
  // Le webhook Slack est optionnel et derrière la même notification : absent, rien ne part.
  if (webhook && /^https:\/\/hooks\.slack\.com\//.test(webhook)) {
    try {
      await fetch(webhook, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: line }),
      });
    } catch {
      logger.warn('Notification Slack non envoyée.');
    }
  }
}

/** Réponse à l'auteur : seulement s'il a laissé une adresse et demandé à être tenu au courant. */
export async function notifyFeedbackReply(
  config: ConfigService,
  report: { ref: string; kind: FeedbackKind; reporterEmail: string; notifyReporter: boolean; reply: string },
): Promise<void> {
  if (!report.notifyReporter || !report.reporterEmail) return;
  await send(
    config,
    report.reporterEmail,
    `[Signalement ${report.ref}] Réponse de l’équipe Alegria`,
    [
      `Votre signalement ${report.ref} (${KIND_LABEL[report.kind]}) a reçu une réponse.`,
      '',
      report.reply,
      '',
      'Vous la retrouvez aussi dans « Mes signalements », sur l’intranet.',
    ].join('\n'),
  );
}
