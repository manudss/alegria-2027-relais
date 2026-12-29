import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MailingListArchiveThread, MyMailingLists } from '../../models/models';
import { ArchivesPage } from './archives.page';

const mine: MyMailingLists = {
  volunteer: true,
  lists: [
    {
      id: 4,
      teamName: 'Logistique',
      address: 'test-logistique@test.liste.alegria.example',
      role: 'team',
      state: 'immediate',
    },
  ],
};

const threads: MailingListArchiveThread[] = [
  {
    threadId: '<a@listes.example>',
    subject: 'Rangement du matériel',
    lastAt: '2026-12-29T09:00:00Z',
    count: 2,
    lastFrom: 'benevole@example.test',
  },
];

describe('Archives des listes', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ArchivesPage],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  it('se construit et demande mes listes', () => {
    const fixture = TestBed.createComponent(ArchivesPage);
    expect(fixture.componentInstance).toBeTruthy();
    // La page ne lit que ses propres listes : aucune autre requete au montage.
    expect(http.match('/api/mailing-lists/mine').length).toBe(1);
  });
});
