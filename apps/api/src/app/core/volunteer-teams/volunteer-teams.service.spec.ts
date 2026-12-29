import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { VolunteerTeamsService } from './volunteer-teams.service';

describe('VolunteerTeamsService', () => {
  it('trim les champs d une equipe a la creation', async () => {
    const team = { id: 1, name: 'Equipe A', code: 'TEAM_A', description: 'Note', isActive: false };
    const teamsRepository = {
      create: vi.fn((payload) => payload),
      save: vi.fn().mockResolvedValue(team),
    };
    const service = new VolunteerTeamsService(
      teamsRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    vi.spyOn(service, 'findTeam').mockResolvedValue(team as never);

    await expect(
      service.createTeam({
        name: '  Equipe A  ',
        code: '  TEAM_A  ',
        description: '  Note  ',
        isActive: false,
      }),
    ).resolves.toEqual(team);
    expect(teamsRepository.create).toHaveBeenCalledWith({
      name: 'Equipe A',
      code: 'TEAM_A',
      description: 'Note',
      isActive: false,
      typeId: null,
      organizationKind: null,
      parentTeamId: null,
    });
  });

  it('refuse une periode de rattachement invalide', async () => {
    const membershipsRepository = {
      create: vi.fn(),
      save: vi.fn(),
    };
    const service = new VolunteerTeamsService(
      {} as never,
      membershipsRepository as never,
      {} as never,
      {} as never,
      {} as never,
    );
    vi.spyOn(service as never, 'findVolunteer').mockResolvedValue({ id: 12 } as never);
    vi.spyOn(service as never, 'findTeam').mockResolvedValue({ id: 4 } as never);

    await expect(
      service.createVolunteerMembership(12, {
        volunteerTeamId: 4,
        startAt: '2027-07-20',
        endAt: '2027-07-19',
        role: 'Coordination',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('bloque un rattachement duplique', async () => {
    const query = {
      innerJoin: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getOne: vi.fn().mockResolvedValue({ id: 99 }),
    };
    const membershipsRepository = {
      createQueryBuilder: vi.fn(() => query),
      create: vi.fn(),
      save: vi.fn(),
      findOneOrFail: vi.fn(),
    };
    const service = new VolunteerTeamsService(
      {} as never,
      membershipsRepository as never,
      {} as never,
      {} as never,
      {} as never,
    );
    vi.spyOn(service as never, 'findVolunteer').mockResolvedValue({ id: 12 } as never);
    vi.spyOn(service as never, 'findTeam').mockResolvedValue({ id: 4 } as never);

    await expect(
      service.createVolunteerMembership(12, {
        volunteerTeamId: 4,
        startAt: '2027-07-20',
        endAt: '2027-07-21',
        role: null,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('liste les équipiers en excluant le bénévole lui-même', async () => {
    const membershipsRepository = {
      findOne: vi.fn().mockResolvedValue({ id: 5, volunteerId: 12, volunteerTeamId: 4 }),
      find: vi.fn().mockResolvedValue([
        { id: 5, volunteerId: 12, volunteer: { firstName: 'Ben', lastName: 'Martin' } },
        { id: 6, volunteerId: 13, volunteer: { firstName: 'Aline', lastName: 'Fabre' } },
      ]),
    };
    const service = new VolunteerTeamsService(
      {} as never,
      membershipsRepository as never,
      {} as never,
      {} as never,
      {} as never,
    );
    vi.spyOn(service as never, 'findVolunteer').mockResolvedValue({ id: 12 } as never);

    const teammates = await service.listTeammates(12, 5);
    expect(teammates).toEqual([
      { id: 6, volunteerId: 13, volunteer: { firstName: 'Aline', lastName: 'Fabre' } },
    ]);
    expect(membershipsRepository.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { volunteerTeamId: 4 } }),
    );
  });

  it('refuse les équipiers d une appartenance qui appartient à un autre bénévole', async () => {
    const membershipsRepository = {
      findOne: vi.fn().mockResolvedValue({ id: 5, volunteerId: 99, volunteerTeamId: 4 }),
      find: vi.fn(),
    };
    const service = new VolunteerTeamsService(
      {} as never,
      membershipsRepository as never,
      {} as never,
      {} as never,
      {} as never,
    );
    vi.spyOn(service as never, 'findVolunteer').mockResolvedValue({ id: 12 } as never);

    await expect(service.listTeammates(12, 5)).rejects.toBeInstanceOf(NotFoundException);
    expect(membershipsRepository.find).not.toHaveBeenCalled();
  });

  it('conserve le code stable d’un nœud de l’organigramme', async () => {
    const teamsRepository = { save: vi.fn(), remove: vi.fn() };
    const service = new VolunteerTeamsService(
      teamsRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    vi.spyOn(service, 'findTeam').mockResolvedValue({
      id: 1,
      code: 'ORG_X',
      organizationKind: 'COMMISSION',
    } as never);

    await expect(service.updateTeam(1, { code: 'AUTRE' })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(teamsRepository.save).not.toHaveBeenCalled();
  });

  describe('suppression d un noeud', () => {
    const build = (counts: { children?: number; members?: number; lists?: number }) => {
      const teamsRepository = {
        save: vi.fn(),
        remove: vi.fn().mockResolvedValue(undefined),
        count: vi.fn().mockResolvedValue(counts.children ?? 0),
      };
      const membershipsRepository = { count: vi.fn().mockResolvedValue(counts.members ?? 0) };
      const mailingListsRepository = { count: vi.fn().mockResolvedValue(counts.lists ?? 0) };
      const service = new VolunteerTeamsService(
        teamsRepository as never,
        membershipsRepository as never,
        {} as never,
        {} as never,
        mailingListsRepository as never,
      );
      vi.spyOn(service, 'findTeam').mockResolvedValue({ id: 9, code: 'COMMISSION_X' } as never);
      return { service, teamsRepository };
    };

    it('supprime un noeud vide', async () => {
      const { service, teamsRepository } = build({});
      await service.removeTeam(9);
      expect(teamsRepository.remove).toHaveBeenCalledWith({ id: 9, code: 'COMMISSION_X' });
    });

    it('refuse un noeud qui porte encore des sous-noeuds', async () => {
      const { service, teamsRepository } = build({ children: 2 });
      await expect(service.removeTeam(9)).rejects.toThrow('noeud-avec-sous-noeuds');
      expect(teamsRepository.remove).not.toHaveBeenCalled();
    });

    it('refuse un noeud qui porte encore des membres', async () => {
      const { service, teamsRepository } = build({ members: 1 });
      await expect(service.removeTeam(9)).rejects.toThrow('noeud-avec-membres');
      expect(teamsRepository.remove).not.toHaveBeenCalled();
    });

    it('refuse un noeud qui porte encore une liste de diffusion', async () => {
      const { service, teamsRepository } = build({ lists: 1 });
      await expect(service.removeTeam(9)).rejects.toThrow('noeud-avec-listes');
      expect(teamsRepository.remove).not.toHaveBeenCalled();
    });
  });

  describe('place dans l organigramme', () => {
    const build = (parent: Record<string, unknown> | null) => {
      const teamsRepository = {
        create: vi.fn((payload) => payload),
        save: vi.fn((payload) => Promise.resolve({ id: 50, ...payload })),
      };
      const service = new VolunteerTeamsService(
        teamsRepository as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      vi.spyOn(service, 'findTeam').mockImplementation(async (id: number) => {
        if (parent && id === 10) return parent as never;
        return { id: 50 } as never;
      });
      return { service, teamsRepository };
    };

    it('exige une commission parente pour une sous-commission', async () => {
      const { service } = build(null);
      await expect(
        service.createTeam({ name: 'Sous', code: 'SOUS', organizationKind: 'SUB_COMMISSION' }),
      ).rejects.toThrow('commission-parente-requise');
    });

    it('refuse une parente qui n est pas une commission', async () => {
      const { service } = build({ id: 10, organizationKind: 'TEAM' });
      await expect(
        service.createTeam({
          name: 'Sous',
          code: 'SOUS',
          organizationKind: 'SUB_COMMISSION',
          parentTeamId: 10,
        }),
      ).rejects.toThrow('commission-parente-invalide');
    });

    it('rattache une sous-commission a sa commission', async () => {
      const { service, teamsRepository } = build({ id: 10, organizationKind: 'COMMISSION' });
      await service.createTeam({
        name: 'Sous',
        code: 'SOUS',
        organizationKind: 'SUB_COMMISSION',
        parentTeamId: 10,
      });
      expect(teamsRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ organizationKind: 'SUB_COMMISSION', parentTeamId: 10 }),
      );
    });

    it('refuse un parent pour une commission ou le COPIL', async () => {
      const { service } = build(null);
      await expect(
        service.createTeam({
          name: 'Comm',
          code: 'COMM',
          organizationKind: 'COMMISSION',
          parentTeamId: 10,
        }),
      ).rejects.toThrow('commission-sans-parent');
    });

    it('laisse une equipe Jour J se rattacher librement', async () => {
      const { service, teamsRepository } = build({ id: 10, organizationKind: 'COMMISSION' });
      await service.createTeam({
        name: 'Jour J',
        code: 'JOURJ',
        organizationKind: 'TEAM',
        parentTeamId: 10,
      });
      expect(teamsRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ organizationKind: 'TEAM', parentTeamId: 10 }),
      );
    });
  });

  describe('types d equipe', () => {
    it('refuse un type inexistant a la creation d une equipe', async () => {
      const service = new VolunteerTeamsService(
        { create: vi.fn() } as never,
        {} as never,
        {} as never,
        { existsBy: vi.fn().mockResolvedValue(false) } as never,
      );
      await expect(service.createTeam({ name: 'A', code: 'A', typeId: 99 })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('rattache un type existant et permet de le retirer', async () => {
      const team: Record<string, unknown> = { id: 1, name: 'A', code: 'A', typeId: null };
      const teamsRepository = { save: vi.fn().mockResolvedValue(team) };
      const typesRepository = { existsBy: vi.fn().mockResolvedValue(true) };
      const service = new VolunteerTeamsService(
        teamsRepository as never,
        {} as never,
        {} as never,
        typesRepository as never,
      );
      vi.spyOn(service, 'findTeam').mockResolvedValue(team as never);
      await service.updateTeam(1, { typeId: 3 });
      expect(team['typeId']).toBe(3);
      await service.updateTeam(1, { typeId: null });
      expect(team['typeId']).toBeNull();
    });

    it('ne touche pas au type quand typeId est absent de la mise a jour', async () => {
      const team: Record<string, unknown> = { id: 1, name: 'A', code: 'A', typeId: 5 };
      const service = new VolunteerTeamsService(
        { save: vi.fn() } as never,
        {} as never,
        {} as never,
        {} as never,
      );
      vi.spyOn(service, 'findTeam').mockResolvedValue(team as never);
      await service.updateTeam(1, { name: 'B' });
      expect(team['typeId']).toBe(5);
    });

    it('normalise le code d un type et refuse un doublon', async () => {
      const typesRepository = {
        existsBy: vi.fn().mockResolvedValue(false),
        create: vi.fn((p) => p),
        save: vi.fn((p) => Promise.resolve(p)),
      };
      const service = new VolunteerTeamsService(
        {} as never,
        {} as never,
        {} as never,
        typesRepository as never,
      );
      const created = await service.createTeamType({
        code: 'Sécurité civile',
        label: ' Sécurité ',
      });
      expect(created.code).toBe('SECURITE_CIVILE');
      expect(created.label).toBe('Sécurité');
      typesRepository.existsBy.mockResolvedValue(true);
      await expect(service.createTeamType({ code: 'secu', label: 'x' })).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('renomme un type sans changer son code ni son id', async () => {
      const type = { id: 4, code: 'SECURITE', label: 'Securite', sortOrder: 10, isActive: true };
      const typesRepository = {
        findOneBy: vi.fn().mockResolvedValue(type),
        save: vi.fn((t) => Promise.resolve(t)),
      };
      const service = new VolunteerTeamsService(
        {} as never,
        {} as never,
        {} as never,
        typesRepository as never,
      );
      const updated = await service.updateTeamType(4, { label: '  Sécurité  ' });
      expect(updated).toMatchObject({ id: 4, code: 'SECURITE', label: 'Sécurité' });
    });
  });
});

describe('Portee des ecritures de rattachement', () => {
  it('refuse une equipe hors de la portee du responsable', async () => {
    const memberships = { create: vi.fn((payload: unknown) => payload) };
    const service = new VolunteerTeamsService(
      {} as never,
      memberships as never,
      {} as never,
      {} as never,
    );
    vi.spyOn(service, 'findVolunteer').mockResolvedValue({ id: 7 } as never);
    const findTeam = vi.spyOn(service, 'findTeam').mockResolvedValue({ id: 11 } as never);

    await expect(
      service.createVolunteerMembership(7, { volunteerTeamId: 11 } as never, [10]),
    ).rejects.toBeInstanceOf(ForbiddenException);
    // La portee se juge avant toute lecture de l'equipe : rien n'est charge inutilement.
    expect(findTeam).not.toHaveBeenCalled();

    // La meme ecriture sans restriction n'est plus refusee pour la portee.
    await expect(
      service.createVolunteerMembership(7, { volunteerTeamId: 11 } as never, null),
    ).rejects.not.toBeInstanceOf(ForbiddenException);
  });
});
