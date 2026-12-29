import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { VolunteerTeamsService } from './volunteer-teams.service';

const today = new Date().toISOString().slice(0, 10);

function build(options: { team?: Record<string, unknown>; memberships?: unknown[] } = {}) {
  const team = options.team ?? {
    id: 7,
    name: 'Liturgie',
    code: 'LITURGIE',
    description: null,
    isActive: true,
    typeId: null,
    organizationKind: 'COMMISSION',
    parentTeamId: null,
  };
  const teamsRepository = {
    findOne: vi.fn().mockResolvedValue(team),
    save: vi.fn((payload) => Promise.resolve(payload)),
    create: vi.fn((payload) => payload),
    count: vi.fn().mockResolvedValue(0),
  };
  const membershipsRepository = {
    find: vi.fn().mockResolvedValue(options.memberships ?? []),
    count: vi.fn().mockResolvedValue(0),
  };
  const service = new VolunteerTeamsService(
    teamsRepository as never,
    membershipsRepository as never,
    {} as never,
    { existsBy: vi.fn().mockResolvedValue(true) } as never,
    { count: vi.fn().mockResolvedValue(0) } as never,
  );
  return { service, teamsRepository, membershipsRepository, team };
}

describe('Gestion d une commission : personnes rattachees', () => {
  it('rend chaque personne avec son role et sa periode', async () => {
    const { service } = build({
      memberships: [
        {
          id: 31,
          volunteerId: 4,
          role: 'Responsable de commission',
          startAt: null,
          endAt: null,
          volunteer: { firstName: 'Anne', lastName: 'Martin', email: 'anne@example.org' },
        },
        {
          id: 32,
          volunteerId: 5,
          role: null,
          startAt: '2020-01-01',
          endAt: '2020-12-31',
          volunteer: { firstName: 'Paul', lastName: 'Durand', email: null },
        },
      ],
    });

    const members = await service.teamMembers(7, null);
    expect(members).toHaveLength(2);
    expect(members[0]).toMatchObject({
      membershipId: 31,
      volunteerId: 4,
      name: 'Anne Martin',
      email: 'anne@example.org',
      isResponsable: true,
      isCurrent: true,
    });
    expect(members[1]).toMatchObject({ name: 'Paul Durand', isResponsable: false, isCurrent: false });
  });

  it('refuse la lecture hors de ses commissions', async () => {
    const { service, membershipsRepository } = build();
    await expect(service.teamMembers(7, [8])).rejects.toBeInstanceOf(NotFoundException);
    expect(membershipsRepository.find).not.toHaveBeenCalled();
  });

  it('nomme une personne sans nom plutot que de rendre une ligne vide', async () => {
    const { service } = build({
      memberships: [
        { id: 1, volunteerId: 2, role: null, startAt: null, endAt: null, volunteer: { firstName: ' ', lastName: null } },
      ],
    });
    await expect(service.teamMembers(7, null)).resolves.toMatchObject([{ name: 'Sans nom' }]);
  });
});

describe('Gestion d une commission : fiche du noeud', () => {
  it('un responsable borne a sa commission change le nom et la description', async () => {
    const { service, teamsRepository } = build();
    await service.updateTeam(7, { name: '  Liturgie et musique  ', description: 'Note' }, [7]);
    expect(teamsRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Liturgie et musique', description: 'Note' }),
    );
  });

  it('refuse a un responsable le code, le statut et la place dans l organigramme', async () => {
    const { service } = build();
    await expect(service.updateTeam(7, { code: 'AUTRE' }, [7])).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.updateTeam(7, { isActive: false }, [7])).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.updateTeam(7, { parentTeamId: 3 }, [7])).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('accepte le formulaire complet quand rien de reserve ne change', async () => {
    const { service, teamsRepository } = build();
    await service.updateTeam(
      7,
      { name: 'Liturgie', code: 'LITURGIE', description: null, isActive: true, typeId: null },
      [7],
    );
    expect(teamsRepository.save).toHaveBeenCalled();
  });

  it('refuse la fiche d une commission qui n est pas la sienne', async () => {
    const { service } = build();
    await expect(service.updateTeam(7, { name: 'X' }, [8])).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('l administration change le code et la place du noeud', async () => {
    const { service, teamsRepository } = build({
      team: {
        id: 7,
        name: 'Liturgie',
        code: 'LITURGIE',
        description: null,
        isActive: true,
        typeId: null,
        organizationKind: 'COMMISSION',
        parentTeamId: null,
      },
    });
    await service.updateTeam(7, { name: 'Liturgie', parentTeamId: null }, null);
    expect(teamsRepository.save).toHaveBeenCalled();
  });
});

describe('Periode de rattachement', () => {
  it('reconnait une personne dont la periode couvre aujourd hui', async () => {
    const { service } = build({
      memberships: [
        {
          id: 1,
          volunteerId: 2,
          role: 'membre',
          startAt: today,
          endAt: today,
          volunteer: { firstName: 'A', lastName: 'B', email: 'a@b.c' },
        },
      ],
    });
    await expect(service.teamMembers(7, null)).resolves.toMatchObject([{ isCurrent: true }]);
  });
});
