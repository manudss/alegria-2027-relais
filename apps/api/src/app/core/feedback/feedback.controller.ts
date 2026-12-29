import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { StreamableFile } from '@nestjs/common';
import { AccessLevelRequired, AccessModule } from '../auth/access-module.decorator';
import { AuthTokenGuard } from '../auth/auth-token.guard';
import { RoleGuard } from '../auth/role.guard';
import { FeedbackService } from './feedback.service';
import type { CreateFeedbackInput } from './feedback.types';

/** Compte connecté : l'identité vient du jeton, jamais du corps de la requête. */
type UserRequest = {
  user: { id: number; email: string; roles: string[] };
  ip?: string;
};

/**
 * Signaler et voter ne demandent aucun droit : tout compte connecté peut le faire.
 * Le tableau de suivi, lui, passe par la matrice de droits (module FEEDBACK).
 *
 * L'ordre des routes compte : `feedback/mine`, `feedback/count` et `feedback/suggestions`
 * sont déclarés avant `feedback/:id`, sinon l'identifiant les avalerait.
 */
@ApiTags('Feedback')
@ApiCookieAuth('cookie')
@UseGuards(AuthTokenGuard, RoleGuard)
@Controller()
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @ApiOperation({ summary: 'Signaler un bug, une suggestion ou une question' })
  @Post('feedback')
  create(@Req() req: UserRequest, @Body() body: CreateFeedbackInput) {
    return this.feedback.create(req.user, body, req.ip ?? '');
  }

  @ApiOperation({ summary: 'Mes signalements, avec la réponse de l’équipe' })
  @Get('feedback/mine')
  mine(@Req() req: UserRequest) {
    return this.feedback.mine(req.user.id);
  }

  @ApiOperation({ summary: 'Compteur de nouveaux signalements (pastille du menu)' })
  @AccessModule('FEEDBACK')
  @Get('feedback/count')
  count() {
    return this.feedback.newCount();
  }

  @ApiOperation({ summary: 'Suggestions votables, triées par votes' })
  @Get('feedback/suggestions')
  suggestions(@Req() req: UserRequest) {
    return this.feedback.suggestions(req.user.id);
  }

  @ApiOperation({ summary: 'Tableau de suivi (droit FEEDBACK, niveau Voir)' })
  @AccessModule('FEEDBACK')
  @Get('feedback')
  list(
    @Req() req: UserRequest,
    @Query()
    query: { status?: string; kind?: string; search?: string; page?: string; pageSize?: string },
  ) {
    return this.feedback.list(req.user.id, query);
  }

  @ApiOperation({ summary: 'Détail : l’administration voit tout, l’auteur son signalement' })
  @Get('feedback/:id')
  detail(@Req() req: UserRequest, @Param('id', ParseIntPipe) id: number) {
    return this.feedback.detail(req.user.id, req.user.roles, id);
  }

  @ApiOperation({ summary: 'La capture d’un signalement : auteur ou administration seulement' })
  @Get('feedback/:id/screenshot')
  async screenshot(
    @Req() req: UserRequest,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<StreamableFile> {
    const file = await this.feedback.screenshot(req.user.id, req.user.roles, id);
    return new StreamableFile(file.content, {
      type: file.mimeType,
      disposition: `inline; filename="${file.filename}"`,
    });
  }

  @ApiOperation({ summary: 'Fin du rassemblement : effacer tous les signalements (droit FEEDBACK, niveau Gérer)' })
  @AccessModule('FEEDBACK')
  @AccessLevelRequired('MANAGE')
  @Delete('feedback')
  purge(@Req() req: UserRequest) {
    return this.feedback.purgeAll(req.user);
  }

  @ApiOperation({ summary: 'Traiter : changer l’état, répondre, noter (droit FEEDBACK, niveau Modifier)' })
  @AccessModule('FEEDBACK')
  @AccessLevelRequired('EDIT')
  @Patch('feedback/:id')
  update(
    @Req() req: UserRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { status?: unknown; reply?: unknown; note?: unknown },
  ) {
    return this.feedback.update(req.user, id, body);
  }

  @ApiOperation({ summary: 'Ajouter ou retirer son +1 sur une suggestion' })
  @Post('feedback/:id/vote')
  vote(@Req() req: UserRequest, @Param('id', ParseIntPipe) id: number) {
    return this.feedback.toggleVote(req.user.id, id);
  }
}
