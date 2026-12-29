import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

/** Cinq mégaoctets, une seule image, PNG ou JPEG : la limite est tenue ici et par la base. */
export const FEEDBACK_SCREENSHOT_MAX_BYTES = 5 * 1024 * 1024;

const DATA_URL = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=\s]+)$/;

export type FeedbackScreenshot = { filename: string; mimeType: string; content: Buffer };

/**
 * La capture jointe. Elle est réduite dans le navigateur avant l'envoi, puis vérifiée ici :
 * le type annoncé ne suffit pas, la signature du fichier doit correspondre. Une capture ne
 * peut pas être publique : elle n'est servie qu'à l'auteur et à l'administration.
 */
@Injectable()
export class FeedbackAttachmentsService {
  constructor(private readonly db: DataSource) {}

  /** Contrôle d'un envoi : type réel du fichier, taille, et rien d'autre. */
  decode(raw: unknown): FeedbackScreenshot {
    if (typeof raw !== 'string') throw new BadRequestException('Capture illisible.');
    const match = DATA_URL.exec(raw.trim());
    if (!match) throw new BadRequestException('Capture refusée : PNG ou JPEG attendu.');
    const declared = match[1] === 'png' ? 'image/png' : 'image/jpeg';
    const content = Buffer.from(match[2], 'base64');
    if (content.length === 0) throw new BadRequestException('Capture vide.');
    if (content.length > FEEDBACK_SCREENSHOT_MAX_BYTES)
      throw new BadRequestException('Capture trop lourde : 5 Mo maximum.');

    // La signature décide, pas le type annoncé : un fichier renommé est refusé.
    const png =
      content.length > 8 &&
      content.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const jpeg = content.length > 3 && content[0] === 255 && content[1] === 216;
    if (declared === 'image/png' && !png)
      throw new BadRequestException('Capture refusée : ce n’est pas une image PNG.');
    if (declared === 'image/jpeg' && !jpeg)
      throw new BadRequestException('Capture refusée : ce n’est pas une image JPEG.');

    const extension = declared === 'image/png' ? 'png' : 'jpg';
    return { filename: `capture-ecran.${extension}`, mimeType: declared, content };
  }

  /** Enregistre la capture d'un signalement qui vient d'être créé. */
  async attach(reportId: number, raw: unknown): Promise<{ byteSize: number }> {
    const screenshot = this.decode(raw);
    await this.db.query(
      `INSERT INTO public.feedback_attachments (report_id, filename, mime_type, byte_size, content)
       VALUES ($1,$2,$3,$4,$5)`,
      [reportId, screenshot.filename, screenshot.mimeType, screenshot.content.length, screenshot.content],
    );
    return { byteSize: screenshot.content.length };
  }

  /** Lecture réservée : l'appelant a déjà vérifié que la personne y a droit. */
  async read(reportId: number): Promise<FeedbackScreenshot | null> {
    const rows = (await this.db.query(
      `SELECT filename, mime_type, content FROM public.feedback_attachments WHERE report_id = $1`,
      [reportId],
    )) as { filename: string; mime_type: string; content: Buffer }[];
    const row = rows[0];
    if (!row) return null;
    return {
      filename: row.filename,
      mimeType: row.mime_type,
      content: Buffer.isBuffer(row.content) ? row.content : Buffer.from(row.content),
    };
  }
}
