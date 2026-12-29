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
import { AccessRightsService } from '../access-rights/access-rights.service';
import { AuthTokenGuard } from '../auth/auth-token.guard';
import { RoleGuard } from '../auth/role.guard';
import {
  AccessModule,
  AccessLevelRequired,
  OwnTeamIds,
  OwnVolunteerIds,
  VolunteerScopeAware,
} from '../auth/access-module.decorator';
import {
  CreateVolunteerTeamDto,
  CreateVolunteerTeamMembershipDto,
  CreateVolunteerTeamTypeDto,
  UpdateVolunteerTeamDto,
  UpdateVolunteerTeamTypeDto,
  UpdateVolunteerTeamMembershipDto,
} from './volunteer-teams.types';
import { VolunteerTeamsService } from './volunteer-teams.service';
import { NotifyVolunteerMailingMutation } from '../mailing-lists/volunteer-mailing-mutation.interceptor';

const READ_ROLES = ['ADMIN', 'COORDINATOR', 'HEALTH', 'VOLUNTEERS', 'LOGISTICS', 'VIEWER'];

/** Compte connecte : l'identite vient du jeton, jamais du corps de la requete. */
type AuthedRequest = { user: { id: number; roles: string[] } };
const WRITE_ROLES = ['ADMIN', 'COORDINATOR'];

@ApiTags('VolunteerTeams')
@ApiCookieAuth('cookie')
@UseGuards(AuthTokenGuard, RoleGuard)
@Controller()
export class VolunteerTeamsController {
  constructor(
    private readonly volunteerTeamsService: VolunteerTeamsService,
    private readonly accessRights: AccessRightsService,
  ) {}

  @ApiOperation({ summary: "Lister les types d'equipes operationnelles" })
  @AccessModule('OPERATIONAL_TEAMS')
  @Get('volunteer-team-types')
  findAllTeamTypes() {
    return this.volunteerTeamsService.findAllTeamTypes();
  }

  @ApiOperation({ summary: "Creer un type d'equipe operationnelle (admin)" })
  @AccessModule('ADMIN')
  @Post('volunteer-team-types')
  createTeamType(@Body() dto: CreateVolunteerTeamTypeDto) {
    return this.volunteerTeamsService.createTeamType(dto);
  }

  @ApiOperation({ summary: "Modifier un type d'equipe operationnelle (admin)" })
  @AccessModule('ADMIN')
  @Patch('volunteer-team-types/:id')
  updateTeamType(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateVolunteerTeamTypeDto) {
    return this.volunteerTeamsService.updateTeamType(id, dto);
  }

  @ApiOperation({ summary: "Supprimer un type d'equipe operationnelle (admin)" })
  @AccessModule('ADMIN')
  @Delete('volunteer-team-types/:id')
  async removeTeamType(@Param('id', ParseIntPipe) id: number) {
    await this.volunteerTeamsService.removeTeamType(id);
    return { deleted: true };
  }

  @ApiOperation({ summary: 'Creer une equipe operationnelle' })
  @AccessModule('OPERATIONAL_TEAMS')
  @AccessLevelRequired('MANAGE')
  @NotifyVolunteerMailingMutation('team-structure')
  @Post('volunteer-teams')
  createTeam(@Body() dto: CreateVolunteerTeamDto) {
    return this.volunteerTeamsService.createTeam(dto);
  }

  @ApiOperation({ summary: 'Lister les equipes operationnelles' })
  @AccessModule('OPERATIONAL_TEAMS')
  @VolunteerScopeAware()
  @Get('volunteer-teams')
  findAllTeams(@OwnTeamIds() teamIds: number[] | null) {
    return this.volunteerTeamsService.findAllTeams(teamIds);
  }

  @ApiOperation({ summary: "Organigramme des equipes avec leur commission de rattachement" })
  @AccessModule('OPERATIONAL_TEAMS')
  @Get('volunteer-teams/organization')
  organization() {
    return this.volunteerTeamsService.organization();
  }

  @ApiOperation({ summary: 'Recuperer une equipe operationnelle par id' })
  @AccessModule('OPERATIONAL_TEAMS')
  @VolunteerScopeAware()
  @Get('volunteer-teams/:id')
  findTeam(@Param('id', ParseIntPipe) id: number, @OwnTeamIds() teamIds: number[] | null) {
    return this.volunteerTeamsService.findVisibleTeam(id, teamIds);
  }

  @ApiOperation({ summary: 'Mettre a jour une equipe operationnelle' })
  @AccessModule('OPERATIONAL_TEAMS')
  @AccessLevelRequired('EDIT')
  @NotifyVolunteerMailingMutation('team-structure')
  @Patch('volunteer-teams/:id')
  async updateTeam(
    @Req() req: AuthedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateVolunteerTeamDto,
  ) {
    return this.volunteerTeamsService.updateTeam(id, dto, await this.infoScope(req));
  }

  @ApiOperation({ summary: 'Personnes rattachees a une equipe operationnelle' })
  @AccessModule('OPERATIONAL_TEAMS')
  @AccessLevelRequired('EDIT')
  @Get('volunteer-teams/:id/members')
  async teamMembers(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.volunteerTeamsService.teamMembers(id, await this.membershipScope(req));
  }

  @ApiOperation({ summary: 'Supprimer une equipe operationnelle' })
  @AccessModule('OPERATIONAL_TEAMS')
  @AccessLevelRequired('MANAGE')
  @NotifyVolunteerMailingMutation('team-structure')
  @Delete('volunteer-teams/:id')
  async removeTeam(@Param('id', ParseIntPipe) id: number) {
    await this.volunteerTeamsService.removeTeam(id);
    return { deleted: true };
  }

  @ApiOperation({ summary: 'Lister les rattachements d un benevole' })
  @AccessModule('OPERATIONAL_TEAMS')
  @VolunteerScopeAware()
  @Get('volunteers/:volunteerId/team-memberships')
  listVolunteerMemberships(
    @Param('volunteerId', ParseIntPipe) volunteerId: number,
    @OwnVolunteerIds() ownVolunteerIds: number[] | null,
  ) {
    return this.volunteerTeamsService.listVolunteerMemberships(volunteerId, ownVolunteerIds);
  }

  @ApiOperation({ summary: 'Creer un rattachement d un benevole a une equipe operationnelle' })
  @AccessModule('OPERATIONAL_TEAMS')
  @AccessLevelRequired('EDIT')
  @NotifyVolunteerMailingMutation('membership')
  @Post('volunteers/:volunteerId/team-memberships')
  async createVolunteerMembership(
    @Req() req: AuthedRequest,
    @Param('volunteerId', ParseIntPipe) volunteerId: number,
    @Body() dto: CreateVolunteerTeamMembershipDto,
  ) {
    return this.volunteerTeamsService.createVolunteerMembership(
      volunteerId,
      dto,
      await this.membershipScope(req),
    );
  }

  @ApiOperation({ summary: 'Mettre a jour un rattachement de benevole' })
  @AccessModule('OPERATIONAL_TEAMS')
  @AccessLevelRequired('EDIT')
  @NotifyVolunteerMailingMutation('membership')
  @Patch('volunteers/:volunteerId/team-memberships/:membershipId')
  async updateVolunteerMembership(
    @Req() req: AuthedRequest,
    @Param('volunteerId', ParseIntPipe) volunteerId: number,
    @Param('membershipId', ParseIntPipe) membershipId: number,
    @Body() dto: UpdateVolunteerTeamMembershipDto,
  ) {
    return this.volunteerTeamsService.updateVolunteerMembership(
      volunteerId,
      membershipId,
      dto,
      await this.membershipScope(req),
    );
  }

  @ApiOperation({ summary: 'Supprimer un rattachement de benevole' })
  @AccessModule('OPERATIONAL_TEAMS')
  @AccessLevelRequired('EDIT')
  @NotifyVolunteerMailingMutation('membership')
  @Delete('volunteers/:volunteerId/team-memberships/:membershipId')
  async removeVolunteerMembership(
    @Req() req: AuthedRequest,
    @Param('volunteerId', ParseIntPipe) volunteerId: number,
    @Param('membershipId', ParseIntPipe) membershipId: number,
  ) {
    await this.volunteerTeamsService.removeVolunteerMembership(
      volunteerId,
      membershipId,
      await this.membershipScope(req),
    );
    return { deleted: true };
  }

  /**
   * Portee des ecritures de rattachement : « toutes les commissions » pour qui a le droit sans
   * restriction, « ses commissions » pour un responsable, rien sinon. Le droit lui-meme est
   * verifie par la garde ; ici on borne ce qu'il autorise.
   */
  private async membershipScope(req: AuthedRequest): Promise<number[] | null> {
    const grants = await this.accessRights.effective(req.user.id, req.user.roles);
    const grant = grants['OPERATIONAL_TEAMS'];
    if (grant && grant.scope === 'ALL') return null;
    return this.accessRights.responsableTeamIds(req.user.id);
  }

  /**
   * Portee de la fiche d'un noeud : l'administration modifie tout, la coordination et les
   * responsables seulement le nom et la description, bornes a leurs commissions.
   */
  private async infoScope(req: AuthedRequest): Promise<number[] | null> {
    const grants = await this.accessRights.effective(req.user.id, req.user.roles);
    const grant = grants['OPERATIONAL_TEAMS'];
    if (grant && grant.level === 'MANAGE') return null;
    return this.accessRights.responsableTeamIds(req.user.id);
  }
}
