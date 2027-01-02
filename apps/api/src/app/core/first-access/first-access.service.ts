import { BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import { NeonAuth, neonConfig } from '../auth/neon-auth';
import { FIRST_ACCESS_TEMPLATE, MailTemplatesService } from './mail-templates.service';
import { sendFirstAccessMail } from './first-access-mail';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const VALIDITY_DAYS = 7;

/**
 * Premiere connexion d'un benevole : jeton a usage unique, lien recu par
 * courriel, choix du mot de passe. Le mot de passe provisoire cree avec le
 * compte ne sert qu'a occuper la place : il n'est jamais communique.
 */
@Injectable()
export class FirstAccessService {
  private readonly logger = new Logger(FirstAccessService.name);

  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
    private readonly neon: NeonAuth,
    private readonly templates: MailTemplatesService,
  ) {}

  /**
   * Emet un jeton et envoie le lien. Une seule ligne par compte : emettre un
   * nouveau lien invalide le precedent.
   */
  async sendForUser(userId: number, origin?: string): Promise<{ sent: boolean; reason?: string }> {
    const [user] = await this.db.query(
      `SELECT id, email, "isActive", neon_auth_id FROM public.users WHERE id = $1`, [userId]);
    if (!user || !user.isActive) throw new NotFoundException('Compte introuvable ou inactif.');
    if (!user.neon_auth_id) throw new ServiceUnavailableException('Ce compte n’est pas rattaché à la connexion actuelle.');

    const token = randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + VALIDITY_DAYS * DAY_MS);
    await this.db.query(`DELETE FROM first_access_tokens WHERE user_id = $1`, [userId]);
    await this.db.query(
      `INSERT INTO first_access_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
      [userId, hash(token), expires]);

    const link = `${this.baseUrl(origin)}/premiere-connexion?jeton=${token}`;
    const [volunteer] = await this.db.query(
      `SELECT "firstName", "lastName" FROM volunteers WHERE user_id = $1 LIMIT 1`, [userId]);
    const rendered = await this.templates.render(FIRST_ACCESS_TEMPLATE, {
      prenom: String(volunteer?.firstName ?? '').trim() || 'bonjour',
      nom: String(volunteer?.lastName ?? '').trim(),
      email: String(user.email),
      lien: link,
      expiration: expires.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }),
      organisation: 'Alegria 2027',
    });
    try {
      await sendFirstAccessMail(this.config, String(user.email), rendered.subject, rendered.html);
      return { sent: true };
    } catch (error) {
      // Le compte existe et le lien est emis : on le dit sans bloquer la validation.
      this.logger.warn(`Courriel de première connexion non envoyé pour le compte ${userId} : ${(error as Error).message}`);
      return { sent: false, reason: (error as Error).message };
    }
  }

  /** Adresse de base du site, sans barre finale. */
  private baseUrl(origin?: string): string {
    return (origin ?? neonConfig().origin).replace(/\/$/, '');
  }

  /**
   * Envoi d'essai d'un modele a une adresse donnee. Aucun jeton n'est emis : un essai ne
   * doit jamais invalider le lien reel d'une personne, et l'apercu comme l'essai doivent
   * montrer le modele demande.
   */
  async sendTest(code: string, email: string): Promise<{ sent: boolean; reason?: string }> {
    const rendered = await this.templates.render(code, {
      prenom: 'Camille',
      nom: 'Durand',
      email,
      lien: `${this.baseUrl()}/premiere-connexion?jeton=${'x'.repeat(43)}`,
      expiration: new Date(Date.now() + VALIDITY_DAYS * DAY_MS).toLocaleDateString('fr-FR', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
      organisation: 'Alegria 2027',
    });
    try {
      await sendFirstAccessMail(this.config, email, rendered.subject, rendered.html);
      return { sent: true };
    } catch (error) {
      this.logger.warn(`Modele ${code} non envoye a ${email} : ${(error as Error).message}`);
      return { sent: false, reason: (error as Error).message };
    }
  }

  /** Consomme un jeton et pose le mot de passe, en validant l'adresse au passage. */
  async complete(token: unknown, password: unknown): Promise<string[]> {
    if (typeof token !== 'string' || !TOKEN.test(token)) throw new BadRequestException('Lien invalide ou expiré.');
    const secret = typeof password === 'string' ? password : '';
    if (secret.length < 8 || secret.length > 128) {
      throw new BadRequestException('Choisissez un mot de passe de 8 à 128 caractères.');
    }
    const rows: { user_id: number; email: string; neon_auth_id: string }[] = await this.db.query(
      `WITH consumed AS (
         DELETE FROM first_access_tokens
          WHERE token_hash = $1 AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP
          RETURNING user_id)
       SELECT c.user_id, u.email, u.neon_auth_id
         FROM consumed c JOIN public.users u ON u.id = c.user_id AND u."isActive"`, [hash(token)]);
    if (rows.length !== 1) throw new BadRequestException('Lien invalide ou expiré.');
    const { email, neon_auth_id: subject } = rows[0];

    const admin = await this.neon.administrator();
    try {
      await admin.changePassword(subject, secret);
      await admin.setEmailVerified(subject);
    } finally {
      await admin.close().catch(() => undefined);
    }
    const session = await this.neon.signIn(email, secret);
    return session.cookies;
  }
}
