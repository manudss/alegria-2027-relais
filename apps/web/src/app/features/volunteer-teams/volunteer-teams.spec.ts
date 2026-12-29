import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { MyAccessService } from '../../core/my-access.service';
import { VolunteerTeam, VolunteerTeamMember } from '../../models/models';
import {
  VolunteerTeamMembershipsApiService,
  VolunteerTeamsApiService,
  VolunteersApiService,
} from '../../services/api.services';
import { ConfirmDialogService } from '../../shared/confirm-dialog.service';
import { VolunteerTeamsPage } from './volunteer-teams';

const team: VolunteerTeam = {
  id: 1,
  name: 'Liturgie',
  code: 'LITURGIE',
  description: 'Service liturgique',
  isActive: true,
  organizationKind: 'COMMISSION',
  parentTeamId: null,
  createdAt: '2027-07-01T00:00:00.000Z',
  updatedAt: '2027-07-02T00:00:00.000Z',
};

const member: VolunteerTeamMember = {
  membershipId: 31,
  volunteerId: 4,
  name: 'Anne Martin',
  email: 'anne@example.org',
  role: 'Responsable',
  isResponsable: true,
  startAt: null,
  endAt: null,
  isCurrent: true,
};

function organization() {
  return of([
    {
      id: 1,
      name: 'Liturgie',
      code: 'LITURGIE',
      organizationKind: 'COMMISSION' as const,
      parentTeamId: null,
      isActive: true,
      commission: { id: 1, code: 'LITURGIE', name: 'Liturgie', kind: 'COMMISSION' as const },
    },
    {
      id: 12,
      name: 'Transport',
      code: 'TRANSPORT',
      organizationKind: 'SUB_COMMISSION' as const,
      parentTeamId: 1,
      isActive: true,
      commission: { id: 1, code: 'LITURGIE', name: 'Liturgie', kind: 'COMMISSION' as const },
    },
    {
      id: 2,
      name: 'Équipe historique',
      code: 'HISTORIQUE',
      organizationKind: null,
      parentTeamId: null,
      isActive: true,
      commission: null,
    },
  ]);
}

function setup(overrides: { can?: () => boolean; deleteError?: unknown } = {}) {
  const api = {
    list: vi.fn(() => of([team])),
    organization: vi.fn(organization),
    members: vi.fn(() => of([member])),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(() =>
      overrides.deleteError ? throwError(() => overrides.deleteError) : of({ deleted: true }),
    ),
  };
  const memberships = { create: vi.fn(() => of({})), update: vi.fn(() => of({})), delete: vi.fn(() => of({})) };
  const volunteers = { listFiltered: vi.fn(() => of([])) };

  TestBed.configureTestingModule({
    imports: [VolunteerTeamsPage],
    providers: [
      { provide: VolunteerTeamsApiService, useValue: api },
      { provide: VolunteerTeamMembershipsApiService, useValue: memberships },
      { provide: VolunteersApiService, useValue: volunteers },
      { provide: MyAccessService, useValue: { load: vi.fn(), can: overrides.can ?? (() => true) } },
      { provide: ConfirmDialogService, useValue: { askDelete: () => of(true) } },
    ],
  });

  const fixture = TestBed.createComponent(VolunteerTeamsPage);
  fixture.componentInstance.ngOnInit();
  return { fixture, api, memberships, volunteers };
}

describe('VolunteerTeamsPage', () => {
  it('charge les équipes, leur commission, et ouvre le formulaire de création', async () => {
    const { fixture } = setup();
    await fixture.whenStable();
    const page = fixture.componentInstance;

    expect(page.items()).toEqual([team]);
    // La commission remplace le type d'équipe dans les écrans.
    expect(page.commissionLabel(1)).toBe('Liturgie');
    expect(page.commissionLabel(2)).toBe('Hors organigramme');
    expect(page.commissionLabel(null)).toBe('—');
    expect(page.organigrammeLabel(team)).toBe('Commission');

    page.create();
    expect(page.opened()).toBe(true);
    expect(page.mode()).toBe('create');
    expect(page.model().typeId).toBeNull();
    expect(page.model().organizationKind).toBeNull();
  });

  it('place une sous-commission sous une commission choisie', async () => {
    const { fixture } = setup();
    await fixture.whenStable();
    const page = fixture.componentInstance;

    page.create();
    page.setKind('SUB_COMMISSION');
    // Seules les commissions peuvent porter une sous-commission.
    expect(page.needsParent()).toBe(true);
    expect(page.parentOptions().map((option) => option.id)).toEqual([1]);

    page.setParent('1');
    expect(page.model()).toMatchObject({ organizationKind: 'SUB_COMMISSION', parentTeamId: 1 });

    // Changer de place remet le parent à zéro.
    page.setKind('COMMISSION');
    expect(page.model()).toMatchObject({ organizationKind: 'COMMISSION', parentTeamId: null });
    expect(page.needsParent()).toBe(false);
  });

  it('montre les personnes rattachées et change un rôle', async () => {
    const { fixture, api, memberships } = setup();
    await fixture.whenStable();
    const page = fixture.componentInstance;

    page.open(team);
    await fixture.whenStable();
    expect(api.members).toHaveBeenCalledWith(1);
    expect(page.members()).toEqual([member]);

    page.setMemberRole(member, 'Membre');
    expect(memberships.update).toHaveBeenCalledWith(4, 31, { role: 'Membre' });
  });

  it('explique pourquoi une commission ne peut pas être supprimée', async () => {
    const { fixture } = setup({
      deleteError: { error: { message: 'noeud-avec-membres' } },
    });
    await fixture.whenStable();
    const page = fixture.componentInstance;

    page.open(team);
    page.remove();
    await fixture.whenStable();

    expect(page.formError()).toContain('personnes sont encore rattachées');
  });

  it('ne propose ni création ni suppression à qui n’a que le droit de modifier', async () => {
    const { fixture } = setup({ can: () => false });
    await fixture.whenStable();
    const page = fixture.componentInstance;

    expect(page.canManage()).toBe(false);
    expect(page.canEdit()).toBe(false);
  });
});
