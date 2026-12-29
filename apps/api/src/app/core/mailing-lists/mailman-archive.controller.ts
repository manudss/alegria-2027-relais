import { createHash, timingSafeEqual } from 'node:crypto';
import {
  Body,
  Controller,
  Headers,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/public.decorator';
import { MailingListsService } from './mailing-lists.service';
import { ArchiveMessageDto } from './mailing-lists.types';

/**
 * Ingestion des archives : c'est l'archiveur de Mailman qui appelle, pas un navigateur.
 * Pas de session ici : un secret partage, compare a temps constant, et une route fermee
 * par defaut tant que l'exploitation n'a pas pose `ALEGRIA_MAILMAN_ARCHIVER_SECRET`.
 */
@ApiTags('MailingLists')
@Controller()
export class MailmanArchiveController {
  constructor(private readonly mailingListsService: MailingListsService) {}

  // Pas de session ici : c'est un secret partage qui autorise l'appel, pas un jeton utilisateur.
  @Public()
  @ApiOperation({ summary: 'Recevoir un message accepte par une liste (archiveur Mailman)' })
  @Post('mailing-lists/archive')
  ingest(
    @Headers('x-alegria-archiver') secret: string | undefined,
    @Body() dto: ArchiveMessageDto,
  ) {
    const expected = process.env.ALEGRIA_MAILMAN_ARCHIVER_SECRET ?? '';
    if (!expected) throw new ServiceUnavailableException('archives-non-configurees');
    const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();
    if (!secret || !timingSafeEqual(digest(secret), digest(expected))) {
      throw new UnauthorizedException('secret-invalide');
    }
    return this.mailingListsService.ingestArchive(dto);
  }
}
