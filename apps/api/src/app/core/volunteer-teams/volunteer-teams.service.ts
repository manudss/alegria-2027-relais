import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  MailingList,
  Volunteer,
  VolunteerTeam,
  VolunteerTeamMembership,
  VolunteerTeamType,
} from '../entities';
import {
  CreateVolunteerTeamDto,
  CreateVolunteerTeamMembershipDto,
  CreateVolunteerTeamTypeDto,
  UpdateVolunteerTeamDto,
  UpdateVolunteerTeamTypeDto,
  UpdateVolunteerTeamMembershipDto,
} from './volunteer-teams.types';
import { stripEdgeUnderscores } from '../text/input-normalize';

const READABLE_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Equipe telle que les ecrans la lisent, avec sa commission de rattachement. */
export interface VolunteerTeamOrganization {
  id: number;
  name: string;
  code: string;
  organizationKind: 'COPIL' | 'COMMISSION' | 'SUB_COMMISSION' | 'TEAM' | null;
  parentTeamId: number | null;
  isActive: boolean;
  commission: {
    id: number;
    code: string;
    name: string;
    kind: 'COMMISSION' | 'SUB_COMMISSION';
  } | null;
}

/** Personne rattachee a un noeud, telle que l'ecran de gestion la montre. */
export interface VolunteerTeamMember {
  membershipId: number;
  volunteerId: number;
  name: string;
  email: string | null;
  role: string | null;
  isResponsable: boolean;
  startAt: string | null;
  endAt: string | null;
  isCurrent: boolean;
}

@Injectable()
export class VolunteerTeamsService {
  constructor(
    @InjectRepository(VolunteerTeam)
    private readonly volunteerTeamsRepository: Repository<VolunteerTeam>,
    @InjectRepository(VolunteerTeamMembership)
    private readonly membershipsRepository: Repository<VolunteerTeamMembership>,
    @InjectRepository(Volunteer)
    private readonly volunteersRepository: Repository<Volunteer>,
    @InjectRepository(VolunteerTeamType)
    private readonly teamTypesRepository: Repository<VolunteerTeamType>,
    @InjectRepository(MailingList)
    private readonly mailingListsRepository: Repository<MailingList>,
  ) {}

  async createTeam(dto: CreateVolunteerTeamDto): Promise<VolunteerTeam> {
    const organization = await this.normalizeOrganization(dto.organizationKind, dto.parentTeamId);
    const team = this.volunteerTeamsRepository.create({
      name: this.requireTrimmedText(dto.name, 'name', 150),
      code: this.requireTrimmedText(dto.code, 'code', 80),
      description: this.normalizeOptionalText(dto.description),
      isActive: dto.isActive ?? true,
      typeId: await this.normalizeTypeId(dto.typeId),
      organizationKind: organization.kind,
      parentTeamId: organization.parentTeamId,
    });

    const saved = await this.volunteerTeamsRepository.save(team);
    return this.findTeam(saved.id);
  }

  /**
   * Organigramme des equipes pour les ecrans : chaque equipe avec la commission ou
   * sous-commission dont elle depend. Remplace le type d'equipe, qui disparait de l'interface.
   */
  async organization(): Promise<VolunteerTeamOrganization[]> {
    const teams = await this.volunteerTeamsRepository.find({
      select: {
        id: true,
        name: true,
        code: true,
        organizationKind: true,
        parentTeamId: true,
        isActive: true,
      },
      order: { name: 'ASC', code: 'ASC' },
    });
    return this.attachCommission(teams);
  }

  /** Ajoute a chaque equipe sa commission de rattachement, sans requete par equipe. */
  private async attachCommission<
    T extends {
      id: number;
      name: string;
      code: string;
      parentTeamId: number | null;
      organizationKind: string | null;
    },
  >(teams: T[]): Promise<(T & { commission: VolunteerTeamOrganization['commission'] })[]> {
    if (!teams.length) return [];
    const all = await this.volunteerTeamsRepository.find({
      select: {
        id: true,
        name: true,
        code: true,
        organizationKind: true,
        parentTeamId: true,
        isActive: true,
      },
      order: { name: 'ASC', code: 'ASC' },
    });
    type Row = {
      id: number;
      name: string;
      code: string;
      parentTeamId: number | null;
      organizationKind: string | null;
    };
    const rows: Row[] = all;
    const byId = new Map(rows.map((team) => [team.id, team]));
    const commissionOf = (team: Row) => {
      const seen = new Set<number>();
      let current: Row | undefined = team;
      while (current && !seen.has(current.id)) {
        seen.add(current.id);
        if (
          current.organizationKind === 'COMMISSION' ||
          current.organizationKind === 'SUB_COMMISSION'
        ) {
          return {
            id: current.id,
            code: current.code,
            name: current.name,
            kind: current.organizationKind as 'COMMISSION' | 'SUB_COMMISSION',
          };
        }
        current = current.parentTeamId === null ? undefined : byId.get(current.parentTeamId);
      }
      return null;
    };
    return teams.map((team) => ({ ...team, commission: commissionOf(team) }));
  }

  /** teamIds : équipes visibles pour un compte à portée « son équipe » / « soi » (null = toutes). */
  async findAllTeams(teamIds: number[] | null = null): Promise<VolunteerTeam[]> {
    if (teamIds !== null && teamIds.length === 0) return [];
    const teams = await this.volunteerTeamsRepository.find({
      ...(teamIds !== null ? { where: { id: In(teamIds) } } : {}),
      relations: { type: true },
      order: { isActive: 'DESC', name: 'ASC', code: 'ASC' },
    });
    // La commission remplace le type d'equipe dans les ecrans : elle est lue ici pour que
    // tous les ecrans qui listent des equipes l'aient sans requete supplementaire.
    return this.attachCommission(teams);
  }

  /** Lecture d'une équipe : 404 si hors des équipes du compte (rien n'est révélé). */
  async findVisibleTeam(id: number, teamIds: number[] | null): Promise<VolunteerTeam> {
    if (teamIds !== null && !teamIds.includes(id)) {
      throw new NotFoundException(`Equipe operationnelle ${id} introuvable`);
    }
    return this.findTeam(id);
  }

  async findTeam(id: number): Promise<VolunteerTeam> {
    const team = await this.volunteerTeamsRepository.findOne({
      where: { id },
      relations: { type: true },
    });

    if (!team) {
      throw new NotFoundException(`Equipe operationnelle ${id} introuvable`);
    }

    return team;
  }

  /**
   * Mise a jour d'un noeud. Un responsable borne a sa commission n'en change que la fiche
   * (nom, description) : le code, le statut, le type et la place dans l'organigramme restent
   * a l'administration.
   */
  async updateTeam(
    id: number,
    dto: UpdateVolunteerTeamDto,
    scope: number[] | null = null,
  ): Promise<VolunteerTeam> {
    const team = await this.findTeam(id);
    if (scope !== null) {
      if (!scope.includes(id)) {
        throw new NotFoundException(`Equipe operationnelle ${id} introuvable`);
      }
      this.assertOnlyInfoChanges(team, dto);
    }

    if (Object.prototype.hasOwnProperty.call(dto, 'name')) {
      team.name = this.requireTrimmedText(dto.name, 'name', 150);
    }

    if (Object.prototype.hasOwnProperty.call(dto, 'description')) {
      team.description = this.normalizeOptionalText(dto.description);
    }

    if (scope === null) {
      if (Object.prototype.hasOwnProperty.call(dto, 'code')) {
        const code = this.requireTrimmedText(dto.code, 'code', 80);
        if (team.organizationKind && code !== team.code) {
          throw new ConflictException("Le code d'une équipe de l'organigramme est stable");
        }
        team.code = code;
      }

      if (Object.prototype.hasOwnProperty.call(dto, 'isActive')) {
        team.isActive = dto.isActive ?? false;
      }

      if (Object.prototype.hasOwnProperty.call(dto, 'typeId')) {
        team.typeId = await this.normalizeTypeId(dto.typeId);
        // La relation chargee prendrait le pas sur typeId a l'enregistrement : on l'ecarte.
        team.type = undefined as never;
      }

      if (
        Object.prototype.hasOwnProperty.call(dto, 'organizationKind') ||
        Object.prototype.hasOwnProperty.call(dto, 'parentTeamId')
      ) {
        const organization = await this.normalizeOrganization(
          dto.organizationKind === undefined
            ? (team.organizationKind ?? null)
            : dto.organizationKind,
          dto.parentTeamId === undefined ? team.parentTeamId : dto.parentTeamId,
        );
        team.organizationKind = organization.kind;
        team.parentTeamId = organization.parentTeamId;
      }
    }

    await this.volunteerTeamsRepository.save(team);
    return this.findTeam(id);
  }

  /** Refuse a un responsable ce qui n'est pas la fiche de sa commission. */
  private assertOnlyInfoChanges(
    team: VolunteerTeam,
    dto: UpdateVolunteerTeamDto,
  ): void {
    const has = (key: keyof UpdateVolunteerTeamDto) =>
      Object.prototype.hasOwnProperty.call(dto, key);
    if (has('code') && this.requireTrimmedText(dto.code, 'code', 80) !== team.code) {
      throw new ForbiddenException('code-reserve-administration');
    }
    if (has('isActive') && (dto.isActive ?? false) !== team.isActive) {
      throw new ForbiddenException('statut-reserve-administration');
    }
    if (has('typeId') && (dto.typeId ?? null) !== (team.typeId ?? null)) {
      throw new ForbiddenException('type-reserve-administration');
    }
    if (
      (has('organizationKind') && (dto.organizationKind ?? null) !== (team.organizationKind ?? null)) ||
      (has('parentTeamId') && (dto.parentTeamId ?? null) !== (team.parentTeamId ?? null))
    ) {
      throw new ForbiddenException('organigramme-reserve-administration');
    }
  }

  /**
   * Personnes rattachees a un noeud, pour l'ecran de gestion : qui est responsable, qui est
   * membre, et de quoi retirer chacun. Borne a ses commissions pour un responsable.
   */
  async teamMembers(id: number, scope: number[] | null = null): Promise<VolunteerTeamMember[]> {
    if (scope !== null && !scope.includes(id)) {
      throw new NotFoundException(`Equipe operationnelle ${id} introuvable`);
    }
    await this.findTeam(id);
    const memberships = await this.membershipsRepository.find({
      where: { volunteerTeamId: id },
      relations: { volunteer: true },
      order: { id: 'ASC' },
    });
    const today = new Date().toISOString().slice(0, 10);
    return memberships.map((membership) => {
      const role = membership.role ?? null;
      const name =
        [membership.volunteer?.firstName, membership.volunteer?.lastName]
          .filter((part) => !!part && String(part).trim().length > 0)
          .join(' ')
          .trim() || 'Sans nom';
      return {
        membershipId: membership.id,
        volunteerId: membership.volunteerId,
        name,
        email: membership.volunteer?.email ?? null,
        role,
        isResponsable: (role ?? '').toLowerCase().includes('responsable'),
        startAt: membership.startAt,
        endAt: membership.endAt,
        isCurrent:
          (!membership.startAt || membership.startAt <= today) &&
          (!membership.endAt || membership.endAt >= today),
      };
    });
  }

  findAllTeamTypes(): Promise<VolunteerTeamType[]> {
    return this.teamTypesRepository.find({
      order: { isActive: 'DESC', sortOrder: 'ASC', label: 'ASC' },
    });
  }

  async createTeamType(dto: CreateVolunteerTeamTypeDto): Promise<VolunteerTeamType> {
    const code = this.normalizeTypeCode(dto.code);
    if (await this.teamTypesRepository.existsBy({ code })) {
      throw new ConflictException(`Un type d'equipe avec le code ${code} existe deja`);
    }
    return this.teamTypesRepository.save(
      this.teamTypesRepository.create({
        code,
        label: this.requireTrimmedText(dto.label, 'label', 120),
        description: this.normalizeOptionalText(dto.description),
        sortOrder: Number.isInteger(dto.sortOrder) ? (dto.sortOrder as number) : 0,
        isActive: dto.isActive ?? true,
      }),
    );
  }

  async updateTeamType(id: number, dto: UpdateVolunteerTeamTypeDto): Promise<VolunteerTeamType> {
    const type = await this.teamTypesRepository.findOneBy({ id });
    if (!type) {
      throw new NotFoundException(`Type d'equipe ${id} introuvable`);
    }
    if (Object.prototype.hasOwnProperty.call(dto, 'code')) {
      const code = this.normalizeTypeCode(dto.code);
      if (code !== type.code && (await this.teamTypesRepository.existsBy({ code }))) {
        throw new ConflictException(`Un type d'equipe avec le code ${code} existe deja`);
      }
      type.code = code;
    }
    if (Object.prototype.hasOwnProperty.call(dto, 'label')) {
      type.label = this.requireTrimmedText(dto.label, 'label', 120);
    }
    if (Object.prototype.hasOwnProperty.call(dto, 'description')) {
      type.description = this.normalizeOptionalText(dto.description);
    }
    if (Object.prototype.hasOwnProperty.call(dto, 'sortOrder') && Number.isInteger(dto.sortOrder)) {
      type.sortOrder = dto.sortOrder as number;
    }
    if (Object.prototype.hasOwnProperty.call(dto, 'isActive')) {
      type.isActive = dto.isActive ?? false;
    }
    return this.teamTypesRepository.save(type);
  }

  /** Les equipes rattachees perdent leur type (SET NULL) : pas de droit ni d'effet en cascade. */
  async removeTeamType(id: number): Promise<void> {
    const type = await this.teamTypesRepository.findOneBy({ id });
    if (!type) {
      throw new NotFoundException(`Type d'equipe ${id} introuvable`);
    }
    await this.teamTypesRepository.remove(type);
  }

  private async normalizeTypeId(typeId: number | null | undefined): Promise<number | null> {
    if (typeId === null || typeId === undefined) {
      return null;
    }
    const id = Number(typeId);
    if (!Number.isInteger(id) || !(await this.teamTypesRepository.existsBy({ id }))) {
      throw new BadRequestException(`Type d'equipe ${typeId} introuvable`);
    }
    return id;
  }

  private normalizeTypeCode(code: string | null | undefined): string {
    const normalized = stripEdgeUnderscores(
      String(code ?? '')
        .slice(0, 120)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_'),
    );
    if (!normalized) {
      throw new BadRequestException('code est obligatoire');
    }
    return normalized.slice(0, 80);
  }

  /**
   * Suppression d'un noeud : refusee des qu'elle emporterait autre chose que le noeud lui-meme.
   * Une commission qui porte des sous-commissions, des membres ou une liste de diffusion se vide
   * d'abord, sinon la cascade effacerait des rattachements et des listes sans que personne ne
   * l'ait demande.
   */
  async removeTeam(id: number): Promise<void> {
    const team = await this.findTeam(id);
    const children = await this.volunteerTeamsRepository.count({ where: { parentTeamId: id } });
    if (children) throw new ConflictException('noeud-avec-sous-noeuds');
    const members = await this.membershipsRepository.count({ where: { volunteerTeamId: id } });
    if (members) throw new ConflictException('noeud-avec-membres');
    const lists = await this.mailingListsRepository.count({ where: { teamId: id } });
    if (lists) throw new ConflictException('noeud-avec-listes');
    await this.volunteerTeamsRepository.remove(team);
  }

  /**
   * Place du noeud dans l'organigramme. Une sous-commission a une commission pour parent, une
   * commission et le COPIL n'en ont pas, une equipe Jour J se rattache ou elle veut.
   */
  private async normalizeOrganization(
    kind: 'COPIL' | 'COMMISSION' | 'SUB_COMMISSION' | 'TEAM' | null | undefined,
    parentTeamId: number | null | undefined,
  ): Promise<{ kind: VolunteerTeam['organizationKind']; parentTeamId: number | null }> {
    if (kind === undefined || kind === null) {
      return { kind: null, parentTeamId: null };
    }
    if (!['COPIL', 'COMMISSION', 'SUB_COMMISSION', 'TEAM'].includes(kind)) {
      throw new BadRequestException('organigramme-invalide');
    }
    const parent =
      parentTeamId === null || parentTeamId === undefined ? null : Number(parentTeamId);
    if (parent !== null && !Number.isInteger(parent)) {
      throw new BadRequestException('organigramme-invalide');
    }
    if (kind === 'SUB_COMMISSION') {
      if (parent === null) throw new BadRequestException('commission-parente-requise');
      const parentTeam = await this.findTeam(parent);
      if (parentTeam.organizationKind !== 'COMMISSION') {
        throw new BadRequestException('commission-parente-invalide');
      }
      return { kind, parentTeamId: parent };
    }
    if (kind === 'COMMISSION' || kind === 'COPIL') {
      if (parent !== null) throw new BadRequestException('commission-sans-parent');
      return { kind, parentTeamId: null };
    }
    if (parent !== null) await this.findTeam(parent);
    return { kind, parentTeamId: parent };
  }

  async listTeammates(
    volunteerId: number,
    membershipId: number,
  ): Promise<VolunteerTeamMembership[]> {
    await this.findVolunteer(volunteerId);

    const membership = await this.membershipsRepository.findOne({
      where: { id: membershipId },
      relations: { volunteer: true },
    });

    if (!membership || membership.volunteerId !== volunteerId) {
      throw new NotFoundException('Aucune appartenance correspondante pour ce bénévole');
    }

    const teammates = await this.membershipsRepository.find({
      where: { volunteerTeamId: membership.volunteerTeamId },
      relations: { volunteer: true },
      order: { volunteer: { lastName: 'ASC', firstName: 'ASC' } },
    });

    return teammates.filter((teammate) => teammate.volunteerId !== volunteerId);
  }

  async listVolunteerMemberships(
    volunteerId: number,
    ownVolunteerIds: number[] | null = null,
  ): Promise<VolunteerTeamMembership[]> {
    // Compte à portée « son équipe » / « soi » : seulement ses propres rattachements.
    if (ownVolunteerIds !== null && !ownVolunteerIds.includes(volunteerId)) {
      throw new NotFoundException(`Bénévole ${volunteerId} introuvable`);
    }
    await this.findVolunteer(volunteerId);

    return this.membershipsRepository.find({
      where: { volunteer: { id: volunteerId } },
      relations: { volunteer: true, volunteerTeam: true },
      order: { createdAt: 'DESC' },
    });
  }

  async createVolunteerMembership(
    volunteerId: number,
    dto: CreateVolunteerTeamMembershipDto,
    allowedTeamIds: number[] | null = null,
  ): Promise<VolunteerTeamMembership> {
    const volunteer = await this.findVolunteer(volunteerId);
    this.assertTeamInScope(dto.volunteerTeamId, allowedTeamIds);
    const volunteerTeam = await this.findTeam(dto.volunteerTeamId);
    const startAt = this.normalizeDate(dto.startAt ?? null, 'startAt');
    const endAt = this.normalizeDate(dto.endAt ?? null, 'endAt');

    this.validatePeriod(startAt, endAt);
    await this.ensureMembershipIsUnique(volunteer.id, volunteerTeam.id, startAt);

    const membership = this.membershipsRepository.create({
      volunteer,
      volunteerId: volunteer.id,
      volunteerTeam,
      volunteerTeamId: volunteerTeam.id,
      startAt,
      endAt,
      role: this.normalizeOptionalText(dto.role),
    });

    return this.saveMembership(membership);
  }

  async updateVolunteerMembership(
    volunteerId: number,
    membershipId: number,
    dto: UpdateVolunteerTeamMembershipDto,
    allowedTeamIds: number[] | null = null,
  ): Promise<VolunteerTeamMembership> {
    const membership = await this.findVolunteerMembership(volunteerId, membershipId);
    // La portee se juge sur l'equipe quittee comme sur l'equipe rejointe.
    this.assertTeamInScope(membership.volunteerTeamId, allowedTeamIds);
    if (dto.volunteerTeamId != null) this.assertTeamInScope(dto.volunteerTeamId, allowedTeamIds);

    if (
      Object.prototype.hasOwnProperty.call(dto, 'volunteerTeamId') &&
      dto.volunteerTeamId != null
    ) {
      membership.volunteerTeam = await this.findTeam(dto.volunteerTeamId);
      membership.volunteerTeamId = membership.volunteerTeam.id;
    }

    if (Object.prototype.hasOwnProperty.call(dto, 'startAt')) {
      membership.startAt = this.normalizeDate(dto.startAt ?? null, 'startAt');
    }

    if (Object.prototype.hasOwnProperty.call(dto, 'endAt')) {
      membership.endAt = this.normalizeDate(dto.endAt ?? null, 'endAt');
    }

    if (Object.prototype.hasOwnProperty.call(dto, 'role')) {
      membership.role = this.normalizeOptionalText(dto.role);
    }

    this.validatePeriod(membership.startAt, membership.endAt);
    await this.ensureMembershipIsUnique(
      membership.volunteer.id,
      membership.volunteerTeam.id,
      membership.startAt,
      membership.id,
    );

    return this.saveMembership(membership);
  }

  async removeVolunteerMembership(
    volunteerId: number,
    membershipId: number,
    allowedTeamIds: number[] | null = null,
  ): Promise<void> {
    const membership = await this.findVolunteerMembership(volunteerId, membershipId);
    this.assertTeamInScope(membership.volunteerTeamId, allowedTeamIds);
    await this.membershipsRepository.remove(membership);
  }

  /** Portee « sa commission » : une liste nulle veut dire « toutes les commissions ». */
  private assertTeamInScope(teamId: number, allowedTeamIds: number[] | null): void {
    if (allowedTeamIds === null) return;
    if (!allowedTeamIds.includes(teamId)) {
      throw new ForbiddenException('hors-perimetre');
    }
  }

  private async findVolunteer(id: number): Promise<Volunteer> {
    const volunteer = await this.volunteersRepository.findOneBy({ id });

    if (!volunteer) {
      throw new NotFoundException(`Benevole ${id} introuvable`);
    }

    return volunteer;
  }

  private async findVolunteerMembership(
    volunteerId: number,
    membershipId: number,
  ): Promise<VolunteerTeamMembership> {
    const membership = await this.membershipsRepository.findOne({
      where: { id: membershipId, volunteer: { id: volunteerId } },
      relations: { volunteer: true, volunteerTeam: true },
    });

    if (!membership) {
      throw new NotFoundException(
        `Rattachement ${membershipId} du benevole ${volunteerId} introuvable`,
      );
    }

    return membership;
  }

  private async ensureMembershipIsUnique(
    volunteerId: number,
    volunteerTeamId: number,
    startAt: string | null,
    excludedMembershipId?: number,
  ): Promise<void> {
    const query = this.membershipsRepository
      .createQueryBuilder('membership')
      .innerJoin('membership.volunteer', 'volunteer')
      .innerJoin('membership.volunteerTeam', 'volunteerTeam')
      .where('volunteer.id = :volunteerId', { volunteerId })
      .andWhere('volunteerTeam.id = :volunteerTeamId', { volunteerTeamId });

    if (startAt === null) {
      query.andWhere('membership.startAt IS NULL');
    } else {
      query.andWhere('membership.startAt = :startAt', { startAt });
    }

    if (excludedMembershipId) {
      query.andWhere('membership.id != :excludedMembershipId', { excludedMembershipId });
    }

    const existing = await query.getOne();

    if (existing) {
      throw new ConflictException('Ce rattachement existe deja pour ce benevole et cette equipe');
    }
  }

  private validatePeriod(startAt: string | null, endAt: string | null): void {
    if (startAt === null || endAt === null) {
      return;
    }

    if (endAt <= startAt) {
      throw new BadRequestException('endAt doit etre posterieur a startAt');
    }
  }

  private normalizeDate(value: string | null, fieldName: string): string | null {
    if (value === null) {
      return null;
    }

    const trimmed = value.trim();

    if (trimmed.length === 0) {
      return null;
    }

    if (!READABLE_DATE.test(trimmed)) {
      throw new BadRequestException(`${fieldName} doit respecter le format YYYY-MM-DD`);
    }

    const parsed = new Date(`${trimmed}T00:00:00.000Z`);

    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`${fieldName} est invalide`);
    }

    const [year, month, day] = trimmed.split('-').map((part) => Number(part));

    if (
      parsed.getUTCFullYear() !== year ||
      parsed.getUTCMonth() + 1 !== month ||
      parsed.getUTCDate() !== day
    ) {
      throw new BadRequestException(`${fieldName} est invalide`);
    }

    return trimmed;
  }

  private normalizeOptionalText(value?: string | null): string | null {
    if (value === undefined || value === null) {
      return null;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  private requireTrimmedText(
    value: string | undefined,
    fieldName: string,
    maxLength: number,
  ): string {
    if (typeof value !== 'string') {
      throw new BadRequestException(`${fieldName} est obligatoire`);
    }

    const trimmed = value.trim();

    if (trimmed.length === 0) {
      throw new BadRequestException(`${fieldName} est obligatoire`);
    }

    if (trimmed.length > maxLength) {
      throw new BadRequestException(`${fieldName} ne doit pas depasser ${maxLength} caracteres`);
    }

    return trimmed;
  }

  private async saveMembership(
    membership: VolunteerTeamMembership,
  ): Promise<VolunteerTeamMembership> {
    const savedMembership = await this.membershipsRepository.save(membership);
    return this.membershipsRepository.findOneOrFail({
      where: { id: savedMembership.id },
      relations: { volunteer: true, volunteerTeam: true },
    });
  }
}
