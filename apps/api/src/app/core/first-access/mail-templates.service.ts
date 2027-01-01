import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

export const FIRST_ACCESS_TEMPLATE = 'volunteer_first_access';
export const LAYOUT_TEMPLATE = 'layout';

/** Variables disponibles dans un modele, documentees pour l'ecran d'administration. */
export const TEMPLATE_VARIABLES = [
  { name: 'prenom', description: 'Prénom du bénévole' },
  { name: 'nom', description: 'Nom du bénévole' },
  { name: 'email', description: 'Adresse e-mail du compte' },
  { name: 'lien', description: 'Lien de première connexion (à usage unique)' },
  { name: 'expiration', description: 'Date d’expiration du lien, en clair' },
  { name: 'organisation', description: 'Nom de l’organisation' },
] as const;

/**
 * Layout global : le corps de chaque message est injecte dans `{{body}}`. Il ne
 * contient ni script ni formulaire, et les couleurs sont celles de l'application.
 */
export const DEFAULT_LAYOUT = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px;background:#f7f7f9;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#222">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px">
    <tr><td style="padding:28px 28px 8px">
      <div style="font-size:22px;font-weight:700;color:#d52f57">Alegria 2027</div>
    </td></tr>
    <tr><td style="padding:8px 28px 28px;font-size:16px;line-height:1.55">{{body}}</td></tr>
    <tr><td style="padding:0 28px 28px;font-size:12px;color:#777">Message automatique. Si vous n’êtes pas à l’origine de cette demande, ignorez ce message.</td></tr>
  </table>
</body></html>`;

export const DEFAULT_FIRST_ACCESS_BODY = `<p>Bonjour {{prenom}},</p>
<p>Votre inscription comme bénévole est validée. Il ne reste qu’à choisir votre mot de passe pour accéder à l’intranet.</p>
<p><a href="{{lien}}" style="display:inline-block;background:#d52f57;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600">Créer mon mot de passe</a></p>
<p>Ce lien est valable jusqu’au {{expiration}} et ne sert qu’une fois. Il valide aussi votre adresse e-mail.</p>
<p>À bientôt,<br>{{organisation}}</p>`;

const DEFAULTS: Record<string, { subject: string; body: string }> = {
  [FIRST_ACCESS_TEMPLATE]: {
    subject: 'Votre accès à l’intranet Alegria',
    body: DEFAULT_FIRST_ACCESS_BODY,
  },
  [LAYOUT_TEMPLATE]: { subject: 'Layout global', body: DEFAULT_LAYOUT },
};

const FORBIDDEN = /<\s*(script|iframe|object|embed|form)\b/i;

@Injectable()
export class MailTemplatesService {
  constructor(private readonly db: DataSource) {}

  async list() {
    const rows: { code: string; subject: string; body: string; updated_at: string }[] =
      await this.db.query(`SELECT code, subject, body, updated_at FROM mail_templates ORDER BY code`);
    const stored = new Map(rows.map((row) => [row.code, row]));
    return Object.keys(DEFAULTS).map((code) => ({
      code,
      subject: stored.get(code)?.subject ?? DEFAULTS[code].subject,
      body: stored.get(code)?.body ?? DEFAULTS[code].body,
      updatedAt: stored.get(code)?.updated_at ?? null,
      customized: stored.has(code),
    }));
  }

  async read(code: string) {
    if (!DEFAULTS[code]) throw new NotFoundException('Modèle inconnu.');
    const [row] = await this.db.query(
      `SELECT code, subject, body, updated_at FROM mail_templates WHERE code = $1`, [code]);
    return {
      code,
      subject: row?.subject ?? DEFAULTS[code].subject,
      body: row?.body ?? DEFAULTS[code].body,
      updatedAt: row?.updated_at ?? null,
      customized: Boolean(row),
    };
  }

  /** Enregistre un modele. Le HTML actif est refuse, comme les secrets dans le sujet. */
  async save(code: string, subject: string, body: string) {
    if (!DEFAULTS[code]) throw new NotFoundException('Modèle inconnu.');
    const cleanSubject = String(subject ?? '').trim();
    const cleanBody = String(body ?? '').trim();
    if (cleanSubject.length < 3 || cleanSubject.length > 200 || /[\r\n]/.test(cleanSubject)) {
      throw new BadRequestException('Le sujet doit tenir sur une ligne, de 3 à 200 caractères.');
    }
    if (cleanBody.length < 20 || cleanBody.length > 20_000) {
      throw new BadRequestException('Le corps doit faire entre 20 et 20 000 caractères.');
    }
    if (FORBIDDEN.test(cleanBody) || FORBIDDEN.test(cleanSubject)) {
      throw new BadRequestException('Le HTML actif (script, formulaire, iframe) n’est pas autorisé.');
    }
    if (code === LAYOUT_TEMPLATE && !cleanBody.includes('{{body}}')) {
      throw new BadRequestException('Le layout doit contenir {{body}}.');
    }
    await this.db.query(
      `INSERT INTO mail_templates (code, subject, body, updated_at) VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
       ON CONFLICT (code) DO UPDATE SET subject = EXCLUDED.subject, body = EXCLUDED.body, updated_at = CURRENT_TIMESTAMP`,
      [code, cleanSubject, cleanBody]);
    return this.read(code);
  }

  /** Remet le modele d'origine. */
  async reset(code: string) {
    if (!DEFAULTS[code]) throw new NotFoundException('Modèle inconnu.');
    await this.db.query(`DELETE FROM mail_templates WHERE code = $1`, [code]);
    return this.read(code);
  }

  /** Rendu : variables remplacees, corps injecte dans le layout. */
  async render(code: string, variables: Record<string, string>) {
    const template = await this.read(code);
    const layout = await this.read(LAYOUT_TEMPLATE);
    const fill = (text: string) =>
      text.replace(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g, (match, name: string) =>
        Object.prototype.hasOwnProperty.call(variables, name) ? variables[name] : match);
    const body = fill(template.body);
    return {
      subject: fill(template.subject),
      html: fill(layout.body).replace(/\{\{\s*body\s*\}\}/g, body),
      body,
    };
  }
}
