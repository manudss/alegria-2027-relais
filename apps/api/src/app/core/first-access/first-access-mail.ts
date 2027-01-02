import { ConfigService } from '@nestjs/config';
import { ServiceUnavailableException } from '@nestjs/common';
import { createTransport } from 'nodemailer';

const unavailable = () =>
  new ServiceUnavailableException(
    "L'envoi des courriels n'est pas configuré. Le compte a bien été créé ; prévenez l'équipe.",
  );

/**
 * Envoi du courriel de premiere connexion. Memes reglages que les codes d'acces
 * des familles (SMTP ou Resend), pour ne pas multiplier les fournisseurs.
 */
export async function sendFirstAccessMail(
  config: ConfigService,
  to: string,
  subject: string,
  html: string,
): Promise<void> {
  const provider = config.get<string>('FAMILY_MAIL_PROVIDER', 'smtp');
  const from = config.get<string>('FAMILY_MAIL_FROM');
  if (!from || from.length > 320 || /[\r\n]/.test(from)) throw unavailable();

  if (provider === 'resend') {
    const key = config.get<string>('FAMILY_RESEND_API_KEY');
    if (!key || /\s/.test(key)) throw unavailable();
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'User-Agent': 'Alegria/1.0',
      },
      body: JSON.stringify({ from, to: [to], subject, html }),
    });
    if (!response.ok) throw unavailable();
    return;
  }

  if (provider !== 'smtp' || !config.get<string>('FAMILY_SMTP_HOST')) throw unavailable();
  await createTransport({
    host: config.get<string>('FAMILY_SMTP_HOST'),
    port: Number(config.get('FAMILY_SMTP_PORT', 587)),
    secure: config.get('FAMILY_SMTP_SECURE') === 'true',
    requireTLS: config.get<string>('FAMILY_SMTP_REQUIRE_TLS', 'true') !== 'false',
    ignoreTLS: config.get<string>('FAMILY_SMTP_IGNORE_TLS', 'false') === 'true',
    auth: config.get('FAMILY_SMTP_USER')
      ? { user: config.get('FAMILY_SMTP_USER'), pass: config.get('FAMILY_SMTP_PASSWORD') }
      : undefined,
    connectionTimeout: 10_000,
  }).sendMail({ from, to, subject, html });
}
