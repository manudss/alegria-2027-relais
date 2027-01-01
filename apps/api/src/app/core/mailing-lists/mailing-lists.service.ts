import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { REFERENCE_MAILING_LISTS } from '../../../database/mailing-lists-reference.data';
import {
  type ListAudience,
  type ListPolicy,
  type MailingListConfig,
  type OrganizationKind,
  defaultListPolicy,
  listConfigErrors,
  suggestedLocalPart,
  toListRule,
} from './mailing-list-catalog';
import { listAddress, resolveListNamespace } from './mailing-list-namespace';
import { type MailingListSpec } from './mailing-list-plan';
import {
  createMailingListSync,
  type MailingListMailmanPort,
  type PendingMailingList,
  type SyncDatabase,
} from './mailing-list-sync';
import { MailmanCore } from './mailman-core';
import { projectVolunteerLists, type VolunteerListSnapshot } from './volunteer-list-projection';
import {
  type OrganizationRows,
  readVolunteerListOrganization,
} from './volunteer-list-source';
import type {
  ArchiveMessageDto,
  CreateMailingListDto,
  MailingListArchiveMessage,
  MailingListArchiveThread,
  MailingListChoice,
  MailingListDirectory,
  MailingListMembers,
  MailingListOverview,
  MailingListOverviewEntry,
  MailingListSyncSummary,
  MyMailingLists,
  UpdateMailingListDto,
} from './mailing-lists.types';

type TeamRow = {
  id: number;
  name: string;
  code: string;
  organizationKind: OrganizationKind | null;
  parentTeamId: number | null;
  isActive: boolean;
};

type SyncRow = {
  listId: number;
  requested: string;
  processed: string;
  lastResult: string | null;
  lastSyncedAt: string | null;
};

type PreferenceRow = { listId: number; volunteerId: number; delivery: string };

const MANAGER_KINDS: readonly OrganizationKind[] = ['COPIL', 'COMMISSION', 'SUB_COMMISSION'];

/** La convention d'adresse d'Emmanuel : `alegria-tous-…` est une diffusion, le reste une équipe. */
const BROADCAST_PREFIX = 'alegria-tous-';

/** Borne de lecture : une liste de diffusion ne depasse pas quelques centaines d'inscrits. */
const MEMBERS_LIMIT = 500;
const isBroadcastAlias = (localPart: string) => localPart.startsWith(BROADCAST_PREFIX);

/** Jour local de l'organisation : les affectations de bénévoles se lisent en Europe/Paris. */
function parisDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function indexById<T extends { id: number }>(rows: readonly T[]): Map<number, T> {
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * Deux drapeaux pour la production, un seul ailleurs.
 *
 * Le drapeau general ouvre le chemin d'ecriture. En mode production il faut en plus
 * `ALEGRIA_MAILMAN_PRODUCTION_WRITE=true` : une variable recopiee depuis la recette, ou un
 * environnement qui herite d'un autre deploiement, ne peut donc pas ecrire dans le noyau de
 * production. Le refus est total (lecture et ecriture) : un port a moitie ouvert n'existe pas.
 */
export function mailmanWriteRefused(
  env: Record<string, string | undefined>,
  mode: string | null,
): boolean {
  if (env.ALEGRIA_MAILMAN_WRITE_ENABLED !== 'true') return true;
  return mode === 'production' && env.ALEGRIA_MAILMAN_PRODUCTION_WRITE !== 'true';
}

@Injectable()
export class MailingListsService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Vue complète : configuration enregistrée, adresses de l'environnement, effectifs résolus
   * et raisons de blocage. Aucune adresse personnelle n'est renvoyée, seulement des compteurs.
   */
  async overview(now = new Date()): Promise<MailingListOverview> {
    const projection = await this.project(now);
    return this.assemble(
      projection.namespace,
      projection.entries,
      projection.teams,
      projection.configured,
    );
  }

  /**
   * Listes ouvertes a synchroniser : soit une configuration prete, soit la raison du blocage.
   * Seules les listes ouvertes sont concernees : une liste fermee ne s'installe pas dans Mailman.
   */
  async syncTargets(): Promise<PendingMailingList[]> {
    const { entries, specs } = await this.project();
    return entries
      .filter((entry) => entry.enabled)
      .map((entry) => ({
        listId: entry.id,
        spec: specs.get(entry.id) ?? null,
        blockedReason: entry.blocked[0]?.reason ?? null,
      }));
  }

  /** Enregistre une demande ; le traitement reste a un executeur explicitement active. */
  async requestSync(mode: 'sync' | 'recreate'): Promise<{ runId: number; lists: number }> {
    if (process.env.ALEGRIA_MAILMAN_SYNC_ENABLED !== 'true') {
      throw new ConflictException('synchronisation-non-activee');
    }
    return this.syncWorker().request(mode);
  }

  /** Dernieres demandes et leur etat, sans donnee personnelle. */
  async runSyncPass(): Promise<unknown> {
    return this.syncWorker().runOnce();
  }

  /**
   * Etat de la synchronisation : demandes recentes et battement de la boucle. Une boucle
   * arretee doit se voir, sinon une liste peut rester muette sans que personne ne le sache.
   */
  async syncStatus(
    limit = 10,
    now = new Date(),
  ): Promise<{
    enabled: boolean;
    intervalSeconds: number;
    lastPassAt: string | null;
    lastStatus: string | null;
    stale: boolean;
    runs: unknown[];
  }> {
    const interval = Number(process.env.ALEGRIA_MAILMAN_SYNC_INTERVAL_SECONDS);
    const intervalSeconds = Number.isFinite(interval) && interval >= 15 ? interval : 60;
    const beats = (await this.dataSource.query(
      `SELECT last_pass_at AS "lastPassAt", last_status AS "lastStatus"
         FROM public.mailing_list_sync_heartbeat WHERE singleton`,
    )) as { lastPassAt: Date | string; lastStatus: string }[];
    const lastPassAt = beats[0]?.lastPassAt ? new Date(beats[0].lastPassAt) : null;
    const runs = (await this.dataSource.query(
      `SELECT id, mode, status, requested_at AS "requestedAt", started_at AS "startedAt",
              finished_at AS "finishedAt", lists_total AS "listsTotal",
              lists_done AS "listsDone", error_code AS "errorCode"
         FROM public.mailing_list_sync_runs ORDER BY id DESC LIMIT $1::int`,
      [limit],
    )) as unknown[];
    return {
      enabled: process.env.ALEGRIA_MAILMAN_SYNC_ENABLED === 'true',
      intervalSeconds,
      lastPassAt: lastPassAt ? lastPassAt.toISOString() : null,
      lastStatus: beats[0]?.lastStatus ?? null,
      // Trois intervalles sans passage : la boucle est consideree comme arretee.
      stale: !lastPassAt || now.getTime() - lastPassAt.getTime() > intervalSeconds * 3000,
      runs,
    };
  }

  private syncWorker() {
    return createMailingListSync({
      database: this.syncDatabase(),
      port: this.mailmanPort(),
      readLists: () => this.syncTargets(),
    });
  }

  /**
   * Le port Mailman refuse par defaut. Il ne s'ouvre que si l'exploitation pose
   * explicitement `ALEGRIA_MAILMAN_WRITE_ENABLED=true`, avec une configuration complete et
   * un espace de noms resolvable : une ouverture demandee a moitie laisse le port ferme
   * plutot que de fabriquer un demi-executeur.
   */
  private mailmanPort(): MailingListMailmanPort {
    const refuse = async (): Promise<never> => {
      throw new Error('Mailman write path is not enabled');
    };
    if (mailmanWriteRefused(process.env, resolveListNamespace().mode)) {
      return { preview: refuse, reconcile: refuse };
    }
    const namespace = resolveListNamespace();
    const endpoint = process.env.ALEGRIA_MAILMAN_CORE_URL?.trim() ?? '';
    const username = process.env.ALEGRIA_MAILMAN_CORE_USER?.trim() ?? '';
    const password = process.env.ALEGRIA_MAILMAN_CORE_PASSWORD ?? '';
    if (!namespace.ready || !endpoint || !username || !password) {
      return { preview: refuse, reconcile: refuse };
    }
    const core = new MailmanCore({
      mode: namespace.mode!,
      ...(namespace.instance ? { stageInstance: namespace.instance } : {}),
      endpoint,
      username,
      password,
      listDomain: namespace.domain!,
    });
    return {
      preview: (spec) => core.preview(spec),
      reconcile: (spec) => core.reconcile(spec),
    };
  }

  /**
   * Enregistre un message accepte par une liste. Idempotent : le meme identifiant de message
   * n'entre qu'une fois, ce qui rend les nouvelles tentatives de l'archiveur sans effet.
   */
  async ingestArchive(dto: ArchiveMessageDto): Promise<{ stored: boolean }> {
    // L'archiveur envoie ce que le noyau connait : `test-logistique` en recette, l'adresse
    // complete, ou l'identifiant pointe. La base garde le nom de reference (`alegria-logistique`)
    // et le prefixe d'installation n'existe que dans l'adresse : on compare donc les deux formes.
    const raw = (dto.list ?? '').trim().toLowerCase();
    const withoutHost = raw.includes('@') ? raw.slice(0, raw.indexOf('@')) : raw;
    const localPart = withoutHost.includes('.')
      ? withoutHost.slice(0, withoutHost.indexOf('.'))
      : withoutHost;
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(localPart)) {
      throw new BadRequestException('liste-inconnue');
    }
    const namespace = resolveListNamespace();
    const config = (await this.readConfigs()).find((row) => {
      if (row.localPart.toLowerCase() === localPart) return true;
      if (!namespace.ready) return false;
      const address = listAddress(row.localPart, namespace).toLowerCase();
      return address === raw || address.split('@')[0] === localPart;
    });
    if (!config) throw new NotFoundException('liste-inconnue');

    const messageId = this.bounded(dto.messageId, 255, 'identifiant de message manquant');
    const subject = this.bounded(dto.subject, 500, null) ?? '(sans sujet)';
    const from = this.bounded(dto.from, 320, 'expediteur manquant') as string;
    if (!from.includes('@')) throw new BadRequestException('expediteur-invalide');
    const sentAt = new Date(dto.date);
    if (Number.isNaN(sentAt.getTime())) throw new BadRequestException('date-invalide');
    // Le corps est ce qui a ete ecrit : garde tel quel, borne pour ne pas absorber un envoi aberrant.
    const body = typeof dto.body === 'string' ? dto.body.slice(0, 200_000) : '';
    const inReplyTo = this.bounded(dto.inReplyTo, 255, null);
    const fromName = this.bounded(dto.fromName, 200, null);
    const attachments = (dto.attachments ?? [])
      .filter((name): name is string => typeof name === 'string' && name.trim().length > 0)
      .slice(0, 20)
      .map((name) => name.trim().slice(0, 200));

    let threadId = messageId as string;
    if (inReplyTo) {
      const parent = (await this.dataSource.query(
        `SELECT thread_id AS "threadId" FROM public.mailing_list_archives
          WHERE list_id = $1::int AND message_id = $2::varchar`,
        [config.id, inReplyTo],
      )) as { threadId: string }[];
      if (parent[0]) threadId = parent[0].threadId;
    }
    const inserted = (await this.dataSource.query(
      `INSERT INTO public.mailing_list_archives
         (list_id, message_id, thread_id, in_reply_to, subject, from_address, from_name,
          sent_at, body, attachment_names)
       VALUES ($1::int, $2::varchar, $3::varchar, $4::varchar, $5::text, $6::varchar,
               $7::varchar, $8::timestamptz, $9::text, $10::text[])
       ON CONFLICT (list_id, message_id) DO NOTHING
       RETURNING id`,
      [
        config.id,
        messageId,
        threadId,
        inReplyTo,
        subject,
        from.toLowerCase(),
        fromName,
        sentAt.toISOString(),
        body,
        attachments,
      ],
    )) as { id: number }[];
    return { stored: inserted.length > 0 };
  }

  /** Fils d'une liste, du plus recent au plus ancien. Reserve aux membres de cette liste. */
  async archiveThreads(userId: number, listId: number): Promise<MailingListArchiveThread[]> {
    await this.assertListMember(userId, listId);
    return (await this.dataSource.query(
      `SELECT thread_id AS "threadId",
              (array_agg(subject ORDER BY sent_at))[1] AS subject,
              max(sent_at) AS "lastAt",
              count(*)::int AS count,
              (array_agg(from_address ORDER BY sent_at DESC))[1] AS "lastFrom"
         FROM public.mailing_list_archives
        WHERE list_id = $1::int
        GROUP BY thread_id
        ORDER BY max(sent_at) DESC
        LIMIT 100`,
      [listId],
    )) as MailingListArchiveThread[];
  }

  /** Messages d'un fil, dans l'ordre. Reserve aux membres de cette liste. */
  async archiveThread(
    userId: number,
    listId: number,
    threadId: string,
  ): Promise<MailingListArchiveMessage[]> {
    await this.assertListMember(userId, listId);
    return (await this.dataSource.query(
      `SELECT message_id AS "messageId", from_address AS "from", from_name AS "fromName",
              subject, sent_at AS "sentAt", body, attachment_names AS attachments
         FROM public.mailing_list_archives
        WHERE list_id = $1::int AND thread_id = $2::varchar
        ORDER BY sent_at ASC
        LIMIT 500`,
      [listId, threadId.slice(0, 255)],
    )) as MailingListArchiveMessage[];
  }

  /** Un champ texte borne, ou la valeur par defaut si le champ est vide. */
  private bounded(value: unknown, limit: number, fallback: string | null): string | null {
    if (typeof value !== 'string' || !value.trim()) {
      if (fallback === null) return null;
      throw new BadRequestException(fallback);
    }
    return value.trim().slice(0, limit);
  }

  /** Membres et responsables d'une liste seulement : les archives ne sont pas publiques. */
  private async assertListMember(userId: number, listId: number): Promise<void> {
    const volunteerId = await this.volunteerOfUser(userId);
    if (volunteerId === null) throw new ForbiddenException('compte-sans-benevole');
    await this.readConfig(listId);
    const projection = await this.project();
    const email = (await this.readVerifiedAddresses()).get(volunteerId) ?? null;
    if (!this.isRecipient(projection.specs.get(listId), email)) {
      throw new ForbiddenException('hors-audience');
    }
  }

  /**
   * Mes listes : celles ou le benevole connecte est destinataire, avec son choix. Un membre
   * qui a quitte une liste la voit encore, pour pouvoir y revenir : c'est la seule facon de
   * defaire un desabonnement sans passer par Mailman.
   */
  async myLists(userId: number): Promise<MyMailingLists> {
    const volunteerId = await this.volunteerOfUser(userId);
    if (volunteerId === null) return { volunteer: false, lists: [] };
    const projection = await this.project();
    const email = (await this.readVerifiedAddresses()).get(volunteerId) ?? null;
    const preferences = await this.readPreferences();
    const left = new Set(
      (await this.readUnsubscriptions())
        .filter((row) => row.volunteerId === volunteerId)
        .map((row) => row.listId),
    );
    const digest = new Set(
      preferences
        .filter((row) => row.volunteerId === volunteerId && row.delivery === 'plaintext_digests')
        .map((row) => row.listId),
    );
    const lists = projection.entries
      .filter(
        (entry) => left.has(entry.id) || this.isRecipient(projection.specs.get(entry.id), email),
      )
      .map((entry) => ({
        id: entry.id,
        teamName: entry.teamName,
        address: entry.address,
        role: entry.role,
        state: left.has(entry.id)
          ? ('left' as const)
          : digest.has(entry.id)
            ? ('digest' as const)
            : ('immediate' as const),
      }));
    return { volunteer: true, lists };
  }

  /**
   * Le choix d'un membre pour une liste. Il ne peut toucher que son propre enregistrement :
   * l'identite vient du compte connecte, jamais de la requete.
   */
  async setMyChoice(userId: number, listId: number, state: MailingListChoice): Promise<void> {
    if (!['immediate', 'digest', 'left'].includes(state)) {
      throw new BadRequestException('choix-invalide');
    }
    const volunteerId = await this.volunteerOfUser(userId);
    if (volunteerId === null) throw new ForbiddenException('compte-sans-benevole');
    await this.readConfig(listId);
    const projection = await this.project();
    const email = (await this.readVerifiedAddresses()).get(volunteerId) ?? null;
    const member = this.isRecipient(projection.specs.get(listId), email);
    const alreadyLeft = (await this.readUnsubscriptions()).some(
      (row) => row.listId === listId && row.volunteerId === volunteerId,
    );
    if (!member && !alreadyLeft) throw new ConflictException('hors-audience');

    if (state === 'left') {
      await this.dataSource.query(
        `INSERT INTO public.mailing_list_unsubscriptions (list_id, volunteer_id)
         VALUES ($1::int, $2::int) ON CONFLICT (list_id, volunteer_id) DO NOTHING`,
        [listId, volunteerId],
      );
    } else {
      await this.dataSource.query(
        `DELETE FROM public.mailing_list_unsubscriptions
          WHERE list_id = $1::int AND volunteer_id = $2::int`,
        [listId, volunteerId],
      );
      await this.dataSource.query(
        `INSERT INTO public.mailing_list_delivery_preferences (list_id, volunteer_id, delivery)
         VALUES ($1::int, $2::int, $3::varchar)
         ON CONFLICT (list_id, volunteer_id)
         DO UPDATE SET delivery = EXCLUDED.delivery, updated_at = now()`,
        [listId, volunteerId, state === 'digest' ? 'plaintext_digests' : 'regular'],
      );
    }
    // Le changement part au passage suivant : une demande explicite evite d'attendre la boucle.
    if (process.env.ALEGRIA_MAILMAN_SYNC_ENABLED === 'true') {
      try {
        await this.syncWorker().request('sync');
      } catch {
        // Un executeur indisponible ne defait pas le choix : il sera applique plus tard.
      }
    }
  }

  /**
   * Personnes rattachees a chaque noeud aujourd'hui, par leur nom. Le role est un champ libre :
   * un responsable est reconnu a son intitule, les autres sont des membres.
   */
  private async readTeamPeople(
    day: string,
  ): Promise<Map<number, { name: string; responsable: boolean }[]>> {
    const rows = (await this.dataSource.query(
      `SELECT m.volunteer_team_id AS "teamId",
              COALESCE(NULLIF(TRIM(v."firstName" || ' ' || v."lastName"), ''), 'Sans nom') AS name,
              lower(COALESCE(m.role, '')) AS role
         FROM public.volunteer_team_memberships m
         JOIN public.volunteers v ON v.id = m.volunteer_id
        WHERE (m."startAt" IS NULL OR m."startAt" <= $1::date)
          AND (m."endAt" IS NULL OR m."endAt" >= $1::date)
        ORDER BY name`,
      [day],
    )) as { teamId: number; name: string; role: string }[];
    const people = new Map<number, { name: string; responsable: boolean }[]>();
    for (const row of rows) {
      const list = people.get(row.teamId) ?? [];
      list.push({ name: row.name, responsable: row.role.includes('responsable') });
      people.set(row.teamId, list);
    }
    return people;
  }

  /** Le benevole rattache au compte connecte, ou null. */
  private async volunteerOfUser(userId: number): Promise<number | null> {
    const rows = (await this.dataSource.query(
      'SELECT id FROM public.volunteers WHERE user_id = $1::int LIMIT 1',
      [userId],
    )) as { id: number }[];
    return rows[0] ? Number(rows[0].id) : null;
  }

  /** Destinataire ou responsable de la liste, d'apres la projection qui alimente Mailman. */
  private isRecipient(spec: MailingListSpec | null | undefined, email: string | null): boolean {
    if (!spec || !email) return false;
    const address = email.trim().toLowerCase();
    return (
      spec.recipients.some((recipient) => recipient.email.trim().toLowerCase() === address) ||
      spec.managers.some((manager) => manager.trim().toLowerCase() === address)
    );
  }

  /** Membres qui ont quitte la liste : le roster Mailman ne les porte plus. */
  private async leftMembers(listId: number) {
    return (await this.dataSource.query(
      `SELECT s.volunteer_id AS "volunteerId", lower(u.email) AS email,
              NULLIF(TRIM(v."firstName" || ' ' || v."lastName"), '') AS name
         FROM public.mailing_list_unsubscriptions s
         JOIN public.volunteers v ON v.id = s.volunteer_id
         LEFT JOIN public.users u ON u.id = v.user_id
        WHERE s.list_id = $1::int
        ORDER BY name NULLS LAST, email`,
      [listId],
    )) as { volunteerId: number; email: string | null; name: string | null }[];
  }

  /**
   * Annuaire des commissions : pour chaque noeud classe, ses listes (equipe et diffusion) avec
   * leur adresse et leur etat. Aucun nom, aucun effectif, aucun etat de synchronisation : la page
   * est lisible par tout benevole connecte, et les adresses personnelles restent en ADMIN.
   */
  async directory(): Promise<MailingListDirectory> {
    const namespace = resolveListNamespace();
    const configs = await this.readConfigs();
    const teams = await this.readTeams();
    const people = await this.readTeamPeople(parisDate());
    const nodes = teams
      .filter((team) => team.organizationKind && MANAGER_KINDS.includes(team.organizationKind))
      .map((team) => ({
        teamId: team.id,
        name: team.name,
        kind: team.organizationKind as 'COPIL' | 'COMMISSION' | 'SUB_COMMISSION',
        parentTeamId: team.parentTeamId,
        responsables: (people.get(team.id) ?? [])
          .filter((person) => person.responsable)
          .map((person) => person.name),
        members: (people.get(team.id) ?? [])
          .filter((person) => !person.responsable)
          .map((person) => person.name),
        lists: configs
          .filter((config) => config.teamId === team.id)
          .map((config) => ({
            role: isBroadcastAlias(config.localPart) ? ('broadcast' as const) : ('team' as const),
            address: namespace.ready ? listAddress(config.localPart, namespace) : null,
            enabled: config.enabled,
          }))
          .sort((left, right) => (left.role === right.role ? 0 : left.role === 'team' ? -1 : 1)),
      }))
      // Toutes les commissions figurent dans l'annuaire, meme sans liste : une sous-commission
      // creee a la main n'en a aucune tant qu'on ne l'a pas provisionnee, et la filtrer la
      // faisait disparaitre de l'arbre (constat d'Emmanuel le 1/1/2027 a 23:48).
      .sort((left, right) => left.name.localeCompare(right.name, 'fr'));
    return { ready: namespace.ready, domain: namespace.domain, nodes };
  }

  /**
   * Inscription reelle d'une liste dans le noyau, en lecture seule. La route est reservee aux
   * administrateurs : c'est la seule vue qui rend des noms et des adresses personnelles.
   */
  async members(id: number): Promise<MailingListMembers> {
    const config = await this.readConfig(id);
    const unsubscribed = await this.leftMembers(id);
    const namespace = resolveListNamespace();
    if (!namespace.ready) {
      return {
        address: config.localPart,
        source: 'mailman',
        available: false,
        reason: 'espace-adresses-indisponible',
        members: [],
        unsubscribed,
        truncated: false,
      };
    }
    const address = listAddress(config.localPart, namespace);
    const core = this.mailmanReader();
    if (!core) {
      return {
        address,
        source: 'mailman',
        available: false,
        reason: 'noyau-non-configure',
        members: [],
        unsubscribed,
        truncated: false,
      };
    }
    try {
      const roster = await core.subscribers(address);
      if (!roster) {
        return {
          address,
          source: 'mailman',
          available: false,
          reason: 'liste-absente-du-noyau',
          members: [],
          unsubscribed,
          truncated: false,
        };
      }
      return {
        address,
        source: 'mailman',
        available: true,
        reason: null,
        members: roster.slice(0, MEMBERS_LIMIT),
        unsubscribed,
        truncated: roster.length > MEMBERS_LIMIT,
      };
    } catch {
      return {
        address,
        source: 'mailman',
        available: false,
        reason: 'noyau-injoignable',
        members: [],
        unsubscribed,
        truncated: false,
      };
    }
  }

  /**
   * Lecteur du noyau : meme configuration que l'executeur, sans l'ouverture en ecriture. Il ne
   * sert qu'a relire une inscription et n'ecrit jamais.
   */
  private mailmanReader(): MailmanCore | null {
    const namespace = resolveListNamespace();
    const endpoint = process.env.ALEGRIA_MAILMAN_CORE_URL?.trim() ?? '';
    const username = process.env.ALEGRIA_MAILMAN_CORE_USER?.trim() ?? '';
    const password = process.env.ALEGRIA_MAILMAN_CORE_PASSWORD ?? '';
    if (!namespace.ready || !endpoint || !username || !password) return null;
    return new MailmanCore({
      mode: namespace.mode!,
      ...(namespace.instance ? { stageInstance: namespace.instance } : {}),
      endpoint,
      username,
      password,
      listDomain: namespace.domain!,
    });
  }

  private syncDatabase(): SyncDatabase {
    return {
      query: async (statement: string, parameters?: unknown[]) =>
        this.dataSource.query(statement, parameters),
      transaction: async (run) =>
        this.dataSource.transaction(async (manager) =>
          run({
            query: async (statement: string, parameters?: unknown[]) =>
              manager.query(statement, parameters),
          }),
        ),
    };
  }

  /** Projection partagee par l'ecran et la synchronisation : aucune divergence possible. */
  private async project(now = new Date()): Promise<{
    namespace: ReturnType<typeof resolveListNamespace>;
    entries: MailingListOverviewEntry[];
    specs: Map<number, MailingListSpec | null>;
    teams: TeamRow[];
    configured: Set<number>;
  }> {
    const namespace = resolveListNamespace();
    const configs = await this.readConfigs();
    const preferences = await this.readPreferences();
    const unsubscriptions = await this.readUnsubscriptions();
    const syncRows = await this.readSyncState();
    const teams = await this.readTeams();
    const verified = await this.readVerifiedAddresses();
    const org = await readVolunteerListOrganization(
      async (statement) => (await this.dataSource.query(statement)) as OrganizationRows[],
      { date: parisDate(now), rules: [], preferences: [], verifiedByVolunteerId: verified },
    );
    const teamById = indexById(teams);
    const syncByList = new Map(syncRows.map((row) => [row.listId, row]));
    const configured = new Set(configs.map((config) => config.teamId));

    const specs = new Map<number, MailingListSpec | null>();
    const entries = configs.map((config) =>
      this.entry(config, teamById, syncByList.get(config.id), namespace),
    );
    if (!namespace.ready) {
      return { namespace, entries, specs, teams, configured };
    }

    const projectable: MailingListConfig[] = [];
    const positions: number[] = [];
    configs.forEach((config, position) => {
      const problem = this.organizationProblem(config, teamById);
      if (problem) {
        entries[position].excluded = [];
        entries[position].blocked = [{ reason: problem, count: 1 }];
        return;
      }
      projectable.push(config);
      positions.push(position);
    });

    const addressByList = new Map(
      configs.map((config) => [config.id, listAddress(config.localPart, namespace)]),
    );
    const snapshot: VolunteerListSnapshot = {
      ...org,
      rules: projectable.map((config) => toListRule(config, addressByList.get(config.id) as string)),
      preferences: preferences.map((row) => ({
        address: addressByList.get(row.listId) as string,
        volunteerId: row.volunteerId,
        delivery: row.delivery as 'regular' | 'plaintext_digests',
      })),
      unsubscribed: unsubscriptions
        .filter((row) => addressByList.has(row.listId))
        .map((row) => ({
          address: addressByList.get(row.listId) as string,
          volunteerId: row.volunteerId,
        })),
    };
    let projected: ReturnType<typeof projectVolunteerLists>;
    try {
      projected = projectVolunteerLists(snapshot);
    } catch {
      // Un instantané incohérent (organigramme ou affectation hors périmètre) ne doit pas
      // rendre la page inutilisable : chaque liste concernée est signalée comme bloquée.
      for (const position of positions) {
        entries[position].ready = false;
        entries[position].recipients = null;
        entries[position].managers = 0;
        entries[position].excluded = [];
        entries[position].blocked = [{ reason: 'instantane-incoherent', count: 1 }];
      }
      return { namespace, entries, specs, teams, configured };
    }
    projected.forEach((result, index) => {
      const position = positions[index];
      const entry = entries[position];
      specs.set(configs[position].id, result.ready ? result.spec : null);
      if (result.ready) {
        entry.ready = true;
        entry.recipients = result.spec.recipients.length;
        entry.managers = result.spec.managers.length;
        entry.blocked = [];
        entry.excluded = result.excluded.map((reason) => ({ ...reason }));
      } else {
        entry.ready = false;
        entry.recipients = null;
        entry.managers = 0;
        entry.blocked = result.reasons.map((reason) => ({ ...reason }));
      }
    });
    return { namespace, entries, specs, teams, configured };
  }

  async create(dto: CreateMailingListDto): Promise<{ id: number; localPart: string }> {
    if (!Number.isSafeInteger(dto.teamId) || dto.teamId <= 0) {
      throw new BadRequestException('equipe-inconnue');
    }
    const teams = await this.readTeams();
    const teamById = indexById(teams);
    const team = teamById.get(dto.teamId);
    if (!team) throw new NotFoundException('equipe-inconnue');
    if (!team.organizationKind) throw new BadRequestException('equipe-hors-organigramme');

    const managerTeamId = dto.managerTeamId ?? team.id;
    const manager = teamById.get(managerTeamId);
    if (!manager) throw new BadRequestException('gestionnaire-inconnu');
    const defaults = defaultListPolicy(team.organizationKind);
    const policy = dto.policy ?? defaults.policy;
    const audience = dto.audience ?? defaults.audience;
    const localPart = dto.localPart ?? suggestedLocalPart(team.code);
    this.assertConfig({
      localPart,
      policy,
      audience,
      teamKind: team.organizationKind,
      managerKind: manager.organizationKind ?? 'TEAM',
      managerInChain: this.isInChain(team.id, managerTeamId, teamById),
    });

    const created = await this.insertList({
      teamId: team.id,
      localPart,
      policy,
      audience,
      managerTeamId,
      includeManagersInAudience: dto.includeManagersInAudience ?? true,
      weeklyDigestEnabled: dto.weeklyDigestEnabled ?? false,
    });
    return created;
  }

  async update(id: number, dto: UpdateMailingListDto): Promise<{ id: number }> {
    const config = await this.readConfig(id);
    const teams = await this.readTeams();
    const teamById = indexById(teams);
    const team = teamById.get(config.teamId);
    if (!team) throw new NotFoundException('equipe-inconnue');
    const manager = teamById.get(config.managerTeamId);
    const policy = dto.policy ?? config.policy;
    const audience = dto.audience ?? config.audience;
    this.assertConfig({
      localPart: config.localPart,
      policy,
      audience,
      teamKind: team.organizationKind ?? 'TEAM',
      managerKind: manager?.organizationKind ?? 'TEAM',
      managerInChain: this.isInChain(team.id, config.managerTeamId, teamById),
    });
    await this.dataSource.query(
      `UPDATE public.mailing_lists
          SET policy = $2::varchar,
              audience = $3::varchar,
              include_managers_in_audience = $4::boolean,
              weekly_digest_enabled = $5::boolean,
              updated_at = now()
        WHERE id = $1::int`,
      [
        id,
        policy,
        audience,
        dto.includeManagersInAudience ?? config.includeManagersInAudience,
        dto.weeklyDigestEnabled ?? config.weeklyDigestEnabled,
      ],
    );
    return { id };
  }

  /**
   * Ouverture de l'envoi, séparée de la configuration : une liste bloquée ne peut pas être
   * ouverte, et la raison est renvoyée telle quelle.
   */
  async setEnabled(id: number, enabled: boolean): Promise<{ id: number; enabled: boolean }> {
    const config = await this.readConfig(id);
    if (enabled) {
      const overview = await this.overview();
      const entry = overview.lists.find((candidate) => candidate.id === id);
      if (!entry?.ready) {
        throw new ConflictException({
          error: 'liste-non-prete',
          reasons: entry?.blocked ?? [{ reason: 'espace-adresses-indisponible', count: 1 }],
        });
      }
    }
    await this.dataSource.query(
      `UPDATE public.mailing_lists SET enabled = $2::boolean, updated_at = now() WHERE id = $1::int`,
      [id, enabled],
    );
    return { id: config.id, enabled };
  }

  /** Retrait réservé à une liste jamais synchronisée et fermée : aucune suppression d'historique. */
  async remove(id: number): Promise<{ deleted: true }> {
    const config = await this.readConfig(id);
    const [state] = (await this.dataSource.query(
      'SELECT requested::text, last_synced_at FROM public.mailing_list_sync_state WHERE list_id = $1::int',
      [id],
    )) as { requested: string; last_synced_at: string | null }[];
    if (config.enabled) throw new ConflictException('liste-ouverte');
    if (state && (Number(state.requested) > 0 || state.last_synced_at)) {
      throw new ConflictException('liste-deja-synchronisee');
    }
    await this.dataSource.query('DELETE FROM public.mailing_lists WHERE id = $1::int', [id]);
    return { deleted: true };
  }

  /**
   * Installe les listes de référence manquantes (une par commission et sous-commission).
   * Idempotent : relancer l'action ne crée aucun doublon et ne modifie aucune configuration.
   */
  async ensureReferenceLists(): Promise<{ created: number }> {
    let created = 0;
    for (const list of REFERENCE_MAILING_LISTS) {
      const rows = (await this.dataSource.query(
        `INSERT INTO public.mailing_lists
           (team_id, local_part, policy, audience, manager_team_id,
            include_managers_in_audience, weekly_digest_enabled, enabled)
         SELECT t.id, $1::varchar, $2::varchar, $3::varchar, m.id, true, false, false
           FROM public.volunteer_teams t
           JOIN public.volunteer_teams m ON m.code = $4::varchar
          WHERE t.code = $5::varchar
            AND NOT EXISTS (SELECT 1 FROM public.mailing_lists l WHERE l.local_part = $1::varchar)
         RETURNING id`,
        [list.localPart, list.policy, list.audience, list.managerTeamCode, list.teamCode],
      )) as { id: number }[];
      created += rows.length;
    }
    await this.dataSource.query(
      `INSERT INTO public.mailing_list_sync_state (list_id)
       SELECT l.id FROM public.mailing_lists l
       ON CONFLICT (list_id) DO NOTHING`,
    );
    return { created };
  }

  private async insertList(input: {
    teamId: number;
    localPart: string;
    policy: string;
    audience: string;
    managerTeamId: number;
    includeManagersInAudience: boolean;
    weeklyDigestEnabled: boolean;
  }): Promise<{ id: number; localPart: string }> {
    try {
      const rows = (await this.dataSource.query(
        `INSERT INTO public.mailing_lists
           (team_id, local_part, policy, audience, manager_team_id,
            include_managers_in_audience, weekly_digest_enabled, enabled)
         VALUES ($1::int, $2::varchar, $3::varchar, $4::varchar, $5::int, $6::boolean, $7::boolean, false)
         RETURNING id`,
        [
          input.teamId,
          input.localPart,
          input.policy,
          input.audience,
          input.managerTeamId,
          input.includeManagersInAudience,
          input.weeklyDigestEnabled,
        ],
      )) as { id: number }[];
      await this.dataSource.query(
        `INSERT INTO public.mailing_list_sync_state (list_id) VALUES ($1::int)
         ON CONFLICT (list_id) DO NOTHING`,
        [rows[0].id],
      );
      return { id: rows[0].id, localPart: input.localPart };
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('alias-deja-utilise');
      }
      throw error;
    }
  }

  private assertConfig(input: Parameters<typeof listConfigErrors>[0]): void {
    const errors = listConfigErrors(input);
    if (errors.length) throw new BadRequestException({ error: 'configuration-invalide', errors });
  }

  private entry(
    config: MailingListConfig,
    teamById: Map<number, TeamRow>,
    sync: SyncRow | undefined,
    namespace: ReturnType<typeof resolveListNamespace>,
  ): MailingListOverviewEntry {
    const team = teamById.get(config.teamId);
    const manager = teamById.get(config.managerTeamId);
    return {
      id: config.id,
      teamId: config.teamId,
      teamName: team?.name ?? '',
      teamKind: (team?.organizationKind ?? 'TEAM') as OrganizationKind,
      parentTeamId: team?.parentTeamId ?? null,
      localPart: config.localPart,
      role: isBroadcastAlias(config.localPart) ? 'broadcast' : 'team',
      address: namespace.ready ? listAddress(config.localPart, namespace) : null,
      policy: config.policy,
      audience: config.audience,
      managerTeamId: config.managerTeamId,
      managerTeamName: manager?.name ?? '',
      includeManagersInAudience: config.includeManagersInAudience,
      weeklyDigestEnabled: config.weeklyDigestEnabled,
      enabled: config.enabled,
      ready: false,
      recipients: null,
      managers: 0,
      excluded: [],
      blocked: namespace.ready ? [] : [{ reason: 'espace-adresses-indisponible', count: 1 }],
      sync: this.syncSummary(sync),
    };
  }

  private syncSummary(sync: SyncRow | undefined): MailingListSyncSummary {
    const requested = Number(sync?.requested ?? 0);
    const processed = Number(sync?.processed ?? 0);
    return {
      requested,
      processed,
      pending: requested > processed,
      lastResult: sync?.lastResult ?? null,
      lastSyncedAt: sync?.lastSyncedAt ? new Date(sync.lastSyncedAt).toISOString() : null,
    };
  }

  private assemble(
    namespace: ReturnType<typeof resolveListNamespace>,
    lists: MailingListOverviewEntry[],
    teams: readonly TeamRow[] = [],
    configured: ReadonlySet<number> = new Set<number>(),
  ): MailingListOverview {
    return {
      namespace: {
        ready: namespace.ready,
        mode: namespace.mode,
        domain: namespace.domain,
        instance: namespace.instance,
        error: namespace.error,
      },
      lists,
      candidates: teams
        .filter((team) => team.organizationKind && !configured.has(team.id))
        .map((team) => ({
          teamId: team.id,
          name: team.name,
          kind: team.organizationKind as OrganizationKind,
          parentTeamId: team.parentTeamId,
        })),
      totals: {
        configured: lists.length,
        enabled: lists.filter((list) => list.enabled).length,
        ready: lists.filter((list) => list.ready).length,
        blocked: lists.filter((list) => list.blocked.length > 0).length,
      },
    };
  }

  /** Un nœud hors organigramme est signalé, jamais projeté avec un roster partiel. */
  private organizationProblem(
    config: MailingListConfig,
    teamById: Map<number, TeamRow>,
  ): string | null {
    const team = teamById.get(config.teamId);
    const manager = teamById.get(config.managerTeamId);
    if (!team || !team.organizationKind) return 'equipe-hors-organigramme';
    if (!manager || !manager.organizationKind || !MANAGER_KINDS.includes(manager.organizationKind)) {
      return 'gestionnaire-hors-organigramme';
    }
    if (!this.isInChain(team.id, manager.id, teamById)) return 'gestionnaire-hors-branche';
    return null;
  }

  private isInChain(
    teamId: number,
    managerTeamId: number,
    teamById: Map<number, TeamRow>,
  ): boolean {
    let current: TeamRow | undefined = teamById.get(teamId);
    const seen = new Set<number>();
    while (current && !seen.has(current.id)) {
      if (current.id === managerTeamId) return true;
      seen.add(current.id);
      current = current.parentTeamId === null ? undefined : teamById.get(current.parentTeamId);
    }
    return false;
  }

  private async readTeams(): Promise<TeamRow[]> {
    return (await this.dataSource.query(
      `SELECT id, name, code, organization_kind AS "organizationKind",
              parent_team_id AS "parentTeamId", "isActive"
         FROM public.volunteer_teams`,
    )) as TeamRow[];
  }

  private async readConfigs(): Promise<MailingListConfig[]> {
    const rows = (await this.dataSource.query(
      `SELECT id, team_id AS "teamId", local_part AS "localPart", policy, audience,
              manager_team_id AS "managerTeamId",
              include_managers_in_audience AS "includeManagersInAudience",
              weekly_digest_enabled AS "weeklyDigestEnabled", enabled
         FROM public.mailing_lists ORDER BY id`,
    )) as MailingListConfig[];
    return rows.map((row) => ({
      ...row,
      policy: row.policy as ListPolicy,
      audience: row.audience as ListAudience,
    }));
  }

  private async readConfig(id: number): Promise<MailingListConfig> {
    const rows = (await this.dataSource.query(
      `SELECT id, team_id AS "teamId", local_part AS "localPart", policy, audience,
              manager_team_id AS "managerTeamId",
              include_managers_in_audience AS "includeManagersInAudience",
              weekly_digest_enabled AS "weeklyDigestEnabled", enabled
         FROM public.mailing_lists WHERE id = $1::int`,
      [id],
    )) as MailingListConfig[];
    if (!rows[0]) throw new NotFoundException('liste-inconnue');
    return rows[0];
  }

  private async readPreferences(): Promise<PreferenceRow[]> {
    return (await this.dataSource.query(
      `SELECT list_id AS "listId", volunteer_id AS "volunteerId", delivery
         FROM public.mailing_list_delivery_preferences`,
    )) as PreferenceRow[];
  }

  private async readUnsubscriptions(): Promise<{ listId: number; volunteerId: number }[]> {
    return (await this.dataSource.query(
      `SELECT list_id AS "listId", volunteer_id AS "volunteerId"
         FROM public.mailing_list_unsubscriptions`,
    )) as { listId: number; volunteerId: number }[];
  }

  private async readSyncState(): Promise<SyncRow[]> {
    return (await this.dataSource.query(
      `SELECT list_id AS "listId", requested::text, processed::text,
              last_result AS "lastResult", last_synced_at AS "lastSyncedAt"
         FROM public.mailing_list_sync_state`,
    )) as SyncRow[];
  }

  /**
   * Preuve d'adresse : le compte lié du bénévole, actif, et rien d'autre. Le champ libre
   * `volunteers.email` n'est jamais lu ici.
   */
  private async readVerifiedAddresses(): Promise<Map<number, string>> {
    const rows = (await this.dataSource.query(
      `SELECT v.id AS "volunteerId", lower(u.email) AS email
         FROM public.volunteers v
         JOIN public.users u ON u.id = v.user_id
        WHERE u."isActive" = true AND u.email IS NOT NULL AND position('@' in u.email) > 1`,
    )) as { volunteerId: number; email: string }[];
    return new Map(rows.map((row) => [Number(row.volunteerId), row.email]));
  }
}
