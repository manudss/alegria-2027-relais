import { BadRequestException, Body, Controller, Get, Param, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AccessModule } from '../auth/access-module.decorator';
import { AuthTokenGuard } from '../auth/auth-token.guard';
import { Public } from '../auth/public.decorator';
import { RoleGuard } from '../auth/role.guard';
import { clearMagicAttempt } from '../auth/magic-mail-attempt';
import { FirstAccessService } from './first-access.service';
import { MailTemplatesService, TEMPLATE_VARIABLES } from './mail-templates.service';

type UserRequest = { user: { id: number; email: string; roles: string[] } };

/** Page « premiere connexion » : le jeton vient du courriel, jamais d'un corps libre. */
@ApiTags('Première connexion')
@Controller('auth/first-access')
export class FirstAccessController {
  constructor(private readonly service: FirstAccessService) {}

  @Public()
  @Post()
  @ApiOperation({ summary: 'Choisir son mot de passe avec le jeton reçu par courriel' })
  async complete(
    @Body() body: { jeton?: unknown; password?: unknown },
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = await this.service.complete(body?.jeton, body?.password);
    res.setHeader('Set-Cookie', [clearMagicAttempt, ...cookies]);
    return { ok: true };
  }
}

/** Modeles de courriel : lecture et edition par l'administration. */
@ApiTags('Modèles de courriel')
@ApiCookieAuth()
@Controller('admin/mail-templates')
@AccessModule('ADMIN')
@UseGuards(AuthTokenGuard, RoleGuard)
export class MailTemplatesController {
  constructor(
    private readonly templates: MailTemplatesService,
    private readonly firstAccess: FirstAccessService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lister les modèles et leurs variables' })
  list() {
    return this.templates.list().then((templates) => ({ templates, variables: TEMPLATE_VARIABLES }));
  }

  @Get(':code')
  read(@Param('code') code: string) {
    return this.templates.read(code);
  }

  @Put(':code')
  save(@Param('code') code: string, @Body() body: { subject?: unknown; body?: unknown }) {
    return this.templates.save(code, String(body?.subject ?? ''), String(body?.body ?? ''));
  }

  @Post(':code/reset')
  reset(@Param('code') code: string) {
    return this.templates.reset(code);
  }

  /**
   * Envoi d'essai du modele demande, a l'adresse du compte connecte : jamais une adresse
   * fournie par l'appelant, et jamais un jeton emis pour un essai.
   */
  @Post(':code/test')
  @ApiOperation({ summary: 'Envoyer un essai du modèle à sa propre adresse' })
  async test(@Param('code') code: string, @Req() req: UserRequest & Request) {
    const email = req.user?.email;
    if (!email) throw new BadRequestException('Adresse du compte introuvable.');
    const sent = await this.firstAccess.sendTest(code, email);
    return { sent: sent.sent, to: email, reason: sent.reason ?? null };
  }
}
