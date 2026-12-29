import { describe, expect, it } from 'vitest';
import { MailmanCore } from './mailman-core';
import { type MailingListSpec, mailmanSettings, planRoster } from './mailing-list-plan';

const config = {
  mode: 'lab' as const,
  endpoint: 'http://127.0.0.1:9999/3.1/',
  username: 'fixture',
  password: 'fixture',
  listDomain: 'lists.alegria.example',
};
const manager = 'responsable@volunteer.example';
const reader = 'benevole@volunteer.example';
const memberId = '1234567890abcdef1234567890abcdef';
const spec: MailingListSpec = {
  address: 'alegria-test@lists.alegria.example',
  displayName: 'Commission (exemple)',
  policy: 'moderated-broadcast',
  weeklyDigestEnabled: true,
  managers: [manager],
  recipients: [
    { email: reader, delivery: 'plaintext_digests' },
    { email: manager, delivery: 'regular' },
  ],
};

describe('Désiré Mailman', () => {
  it('ne rend pas les listes ni leurs annonces publiques et coupe les mails d’enrôlement', () => {
    expect(mailmanSettings(spec)).toMatchObject({
      advertised: false,
      archive_policy: 'private',
      subscription_policy: 'moderate',
      unsubscription_policy: 'confirm',
      include_rfc2369_headers: true,
      send_welcome_message: false,
      send_goodbye_message: false,
      digest_size_threshold: 0,
      digest_send_periodic: true,
      digest_volume_frequency: 'daily',
      default_member_action: 'hold',
      default_nonmember_action: 'discard',
    });
  });

  it('sépare préférence de livraison, droit de parole et rôle de gestion', () => {
    expect(planRoster(spec, [])).toEqual([
      {
        kind: 'add',
        email: reader,
        role: 'member',
        delivery: 'plaintext_digests',
        posting: 'hold',
      },
      { kind: 'add', email: manager, role: 'member', delivery: 'regular', posting: 'defer' },
      { kind: 'add', email: manager, role: 'owner' },
      { kind: 'add', email: manager, role: 'moderator' },
    ]);
  });

  it('ouvre la liste d’équipe aux expéditeurs extérieurs, sans modération', () => {
    expect(mailmanSettings({ ...spec, policy: 'team-discussion' })).toMatchObject({
      default_member_action: 'defer',
      default_nonmember_action: 'accept',
      reply_goes_to_list: 'point_to_list',
    });
  });

  it('reecrit le From de toutes les listes pour rester signe et aligne', () => {
    for (const policy of ['team-discussion', 'moderated-broadcast', 'copil-broadcast'] as const) {
      expect(mailmanSettings({ ...spec, policy })).toMatchObject({
        dmarc_mitigate_action: 'munge_from',
        dmarc_mitigate_unconditionally: true,
      });
    }
  });

  it('propose le récapitulatif quotidien partout et applique le choix du membre', () => {
    const general: MailingListSpec = {
      ...spec,
      policy: 'copil-broadcast',
      weeklyDigestEnabled: false,
    };
    expect(mailmanSettings(general)).toMatchObject({
      default_member_action: 'reject',
      digests_enabled: true,
      digest_send_periodic: true,
      digest_volume_frequency: 'daily',
    });
    expect(planRoster(general, [])[0]).toMatchObject({
      email: reader,
      delivery: 'plaintext_digests',
      posting: '',
    });
  });

  it('désinscrit d’abord un ancien membre et ne modifie pas un membre identique', () => {
    expect(
      planRoster({ ...spec, managers: [], policy: 'team-discussion' }, [
        {
          id: memberId,
          email: reader,
          role: 'member',
          delivery: 'plaintext_digests',
          posting: 'defer',
        },
        { id: '1'.repeat(32), email: 'sortant@volunteer.example', role: 'member' },
      ])[0],
    ).toEqual({ kind: 'remove', id: '1'.repeat(32), role: 'member' });
  });

  it('refuse une adresse de liste non gérée, un instantané contradictoire ou un responsable non résolu', () => {
    expect(() => planRoster({ ...spec, address: 'autre@lists.alegria.example' }, [])).toThrow();
    expect(() =>
      planRoster(
        { ...spec, recipients: [...spec.recipients, { email: reader, delivery: 'regular' }] },
        [],
      ),
    ).toThrow();
    expect(() => planRoster({ ...spec, recipients: [] }, [])).toThrow();
  });
});

describe('Frontière Mailman Core', () => {
  it('interdit les écritures distantes et la transmission des identifiants sur un réseau HTTP', async () => {
    const mustNotFetch: typeof fetch = () => {
      throw new Error('Unexpected request');
    };
    expect(
      () => new MailmanCore({ ...config, endpoint: 'http://test.example/3.1/' }, mustNotFetch),
    ).toThrow();
    const remote = new MailmanCore(
      { ...config, endpoint: 'https://test.example/3.1/' },
      mustNotFetch,
    );
    await expect(remote.reconcileIsolated(spec)).rejects.toThrow('loopback lab');
  });

  it('ne rend aucun nom ni adresse de bénévole dans l’aperçu ni l’erreur fournisseur', async () => {
    const absent = new MailmanCore(config, async () => new Response(null, { status: 404 }));
    expect(await absent.preview(spec)).toEqual({ create: true, added: 4, removed: 0, updated: 0 });
    const unavailable = new MailmanCore(config, async () => new Response(manager, { status: 500 }));
    await expect(unavailable.preview(spec)).rejects.toThrow(
      /^Unexpected Mailman Core status: 500$/,
    );
  });
});
