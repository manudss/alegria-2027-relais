import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AccessModule } from '../auth/access-module.decorator';
import { AuthTokenGuard } from '../auth/auth-token.guard';
import { RoleGuard } from '../auth/role.guard';
import { MailingListsService } from './mailing-lists.service';
import {
  CreateMailingListDto,
  SetMailingListActivationDto,
  SetMailingListChoiceDto,
  UpdateMailingListDto,
} from './mailing-lists.types';

/** Compte connecte : l'identite vient du jeton, jamais du corps de la requete. */
type UserRequest = { user: { id: number } };

@ApiTags('MailingLists')
@ApiCookieAuth('cookie')
@UseGuards(AuthTokenGuard, RoleGuard)
@Controller()
export class MailingListsController {
  constructor(private readonly mailingListsService: MailingListsService) {}

  @ApiOperation({ summary: 'Archives d’une liste : ses fils, du plus récent au plus ancien' })
  @Get('mailing-lists/:id/archives')
  archiveThreads(@Req() req: UserRequest, @Param('id', ParseIntPipe) id: number) {
    return this.mailingListsService.archiveThreads(req.user.id, id);
  }

  @ApiOperation({ summary: 'Messages d’un fil d’archive, dans l’ordre' })
  @Get('mailing-lists/:id/archives/:threadId')
  archiveThread(
    @Req() req: UserRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('threadId') threadId: string,
  ) {
    return this.mailingListsService.archiveThread(req.user.id, id, threadId);
  }

  @ApiOperation({
    summary: 'Mes listes et mon choix : immédiat, récapitulatif quotidien, ou parti',
  })
  @Get('mailing-lists/mine')
  mine(@Req() req: UserRequest) {
    return this.mailingListsService.myLists(req.user.id);
  }

  @ApiOperation({ summary: 'Choisir le récapitulatif quotidien, l’immédiat, ou quitter la liste' })
  @Post('mailing-lists/:id/choice')
  setChoice(
    @Req() req: UserRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetMailingListChoiceDto,
  ) {
    return this.mailingListsService.setMyChoice(req.user.id, id, dto.state);
  }

  @ApiOperation({
    summary: "Annuaire des commissions : adresses des listes par nœud, sans donnée personnelle",
  })
  @Get('mailing-lists/directory')
  directory() {
    return this.mailingListsService.directory();
  }

  @ApiOperation({ summary: "Lister les listes de diffusion de l'organigramme et leur état" })
  @AccessModule('OPERATIONAL_TEAMS')
  @Get('mailing-lists')
  overview() {
    return this.mailingListsService.overview();
  }

  @ApiOperation({
    summary: "Inscription réelle d'une liste dans Mailman (noms et adresses, ADMIN seulement)",
  })
  @AccessModule('ADMIN')
  @Get('mailing-lists/:id/members')
  members(@Param('id', ParseIntPipe) id: number) {
    return this.mailingListsService.members(id);
  }

  @ApiOperation({ summary: "Créer une liste de diffusion sur un nœud de l'organigramme" })
  @AccessModule('ADMIN')
  @Post('mailing-lists')
  create(@Body() dto: CreateMailingListDto) {
    return this.mailingListsService.create(dto);
  }

  @ApiOperation({
    summary: 'Installer les listes de référence manquantes (commissions et sous-commissions)',
  })
  @AccessModule('ADMIN')
  @Post('mailing-lists/reference')
  ensureReferenceLists() {
    return this.mailingListsService.ensureReferenceLists();
  }

  @ApiOperation({ summary: 'Régler une liste : politique, audience, gestionnaires, récapitulatif' })
  @AccessModule('ADMIN')
  @Patch('mailing-lists/:id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateMailingListDto) {
    return this.mailingListsService.update(id, dto);
  }

  @ApiOperation({ summary: 'Demander une synchronisation des listes ouvertes' })
  @AccessModule('ADMIN')
  @Post('mailing-lists/sync')
  requestSync() {
    return this.mailingListsService.requestSync('sync');
  }

  @ApiOperation({ summary: 'Demander une reconstruction complete des listes ouvertes' })
  @AccessModule('ADMIN')
  @Post('mailing-lists/recreate')
  requestRecreate() {
    return this.mailingListsService.requestSync('recreate');
  }

  @ApiOperation({ summary: 'Etat de la synchronisation : demandes recentes et battement de la boucle' })
  @AccessModule('ADMIN')
  @Get('mailing-lists/runs')
  runs() {
    return this.mailingListsService.syncStatus();
  }

  @ApiOperation({ summary: "Ouvrir ou fermer l'envoi d'une liste" })
  @AccessModule('ADMIN')
  @Post('mailing-lists/:id/activation')
  setActivation(@Param('id', ParseIntPipe) id: number, @Body() dto: SetMailingListActivationDto) {
    return this.mailingListsService.setEnabled(id, dto.enabled === true);
  }

  @ApiOperation({ summary: 'Retirer une liste jamais synchronisée et fermée' })
  @AccessModule('ADMIN')
  @Delete('mailing-lists/:id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.mailingListsService.remove(id);
  }
}
