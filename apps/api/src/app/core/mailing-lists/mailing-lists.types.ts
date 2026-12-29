import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { LIST_AUDIENCES, LIST_POLICIES } from './mailing-list-catalog';

export class CreateMailingListDto {
  @ApiProperty({ example: 12, description: "Nœud d'organigramme porteur de la liste" })
  teamId!: number;

  @ApiPropertyOptional({ example: 'alegria-logistique-transport' })
  localPart?: string;

  @ApiPropertyOptional({ enum: LIST_POLICIES })
  policy?: string;

  @ApiPropertyOptional({ enum: LIST_AUDIENCES })
  audience?: string;

  @ApiPropertyOptional({ example: 11, description: 'Nœud gestionnaire (lui-même ou un ancêtre)' })
  managerTeamId?: number;

  @ApiPropertyOptional({ example: true })
  includeManagersInAudience?: boolean;

  @ApiPropertyOptional({ example: false })
  weeklyDigestEnabled?: boolean;
}

export class UpdateMailingListDto {
  @ApiPropertyOptional({ enum: LIST_POLICIES })
  policy?: string;

  @ApiPropertyOptional({ enum: LIST_AUDIENCES })
  audience?: string;

  @ApiPropertyOptional({ example: true })
  includeManagersInAudience?: boolean;

  @ApiPropertyOptional({ example: false })
  weeklyDigestEnabled?: boolean;
}

export class SetMailingListActivationDto {
  @ApiProperty({ example: true, description: "Ouvre ou ferme l'envoi de la liste" })
  enabled!: boolean;
}

export interface MailingListBlockedReason {
  reason: string;
  count: number;
}

export interface MailingListSyncSummary {
  requested: number;
  processed: number;
  pending: boolean;
  lastResult: string | null;
  lastSyncedAt: string | null;
}

export interface MailingListOverviewEntry {
  id: number;
  teamId: number;
  teamName: string;
  teamKind: 'COPIL' | 'COMMISSION' | 'SUB_COMMISSION' | 'TEAM';
  parentTeamId: number | null;
  localPart: string;
  /** `team` : discussion interne au nœud. `broadcast` : diffusion sous le préfixe `tous-`. */
  role: 'team' | 'broadcast';
  /** Null quand l'espace d'adresses de l'environnement n'est pas configuré. */
  address: string | null;
  policy: string;
  audience: string;
  managerTeamId: number;
  managerTeamName: string;
  includeManagersInAudience: boolean;
  weeklyDigestEnabled: boolean;
  enabled: boolean;
  ready: boolean;
  recipients: number | null;
  managers: number;
  blocked: MailingListBlockedReason[];
  /** Membres écartés de l'envoi, par exemple sans compte à adresse confirmée. */
  excluded: MailingListBlockedReason[];
  sync: MailingListSyncSummary;
}

export interface MailingListOverview {
  namespace: {
    ready: boolean;
    mode: string | null;
    domain: string | null;
    instance: string | null;
    error: string | null;
  };
  lists: MailingListOverviewEntry[];
  /** Noeuds classes de l'organigramme qui n'ont pas encore de liste. */
  candidates: { teamId: number; name: string; kind: string; parentTeamId: number | null }[];
  totals: { configured: number; enabled: number; ready: number; blocked: number };
}

/** Une inscription telle que Mailman la connait. Les noms et adresses ne sortent qu'en ADMIN. */
export interface MailingListMember {
  email: string;
  name: string | null;
  role: 'member' | 'owner' | 'moderator';
  /** `plaintext_digests` : le membre recoit le recapitulatif quotidien. */
  delivery: string | null;
}

/** Un membre qui a quitte la liste : absent du roster, present ici avec son choix. */
export interface MailingListLeftMember {
  volunteerId: number;
  email: string | null;
  name: string | null;
}

/** Le choix d'un membre pour une liste : immediat, recapitulatif quotidien, ou parti. */
export type MailingListChoice = 'immediate' | 'digest' | 'left';

export interface MyMailingList {
  id: number;
  teamName: string;
  address: string | null;
  role: 'team' | 'broadcast';
  state: MailingListChoice;
}

export interface MyMailingLists {
  /** Faux quand le compte connecte n'est rattache a aucun benevole. */
  volunteer: boolean;
  lists: MyMailingList[];
}

export interface MailingListMembers {
  /** Adresse de la liste dans l'espace de l'environnement. */
  address: string;
  /** `mailman` : l'inscription vient du noyau, pas d'un calcul local. */
  source: 'mailman';
  available: boolean;
  /** Pourquoi la lecture n'a pas abouti, quand `available` est faux. */
  reason: string | null;
  members: MailingListMember[];
  /** Membres qui ont quitte la liste : le roster ne les porte plus, l'intranet si. */
  unsubscribed: MailingListLeftMember[];
  /** Vrai quand la liste renvoyee est tronquee a la borne de lecture. */
  truncated: boolean;
}

export class SetMailingListChoiceDto {
  @ApiProperty({ enum: ['immediate', 'digest', 'left'], example: 'digest' })
  state!: MailingListChoice;
}

/** Une liste telle que l'annuaire des commissions la publie : adresse et état, rien d'autre. */
export interface MailingListDirectoryEntry {
  role: 'team' | 'broadcast';
  address: string | null;
  enabled: boolean;
}

/** Un nœud classé de l'organigramme et ses listes. Aucun nom, aucun effectif. */
export interface MailingListDirectoryNode {
  teamId: number;
  name: string;
  kind: 'COPIL' | 'COMMISSION' | 'SUB_COMMISSION';
  parentTeamId: number | null;
  /** Responsables du nœud, par leur nom : la page les affiche (décision d'Emmanuel). */
  responsables: string[];
  /** Autres membres du nœud. */
  members: string[];
  lists: MailingListDirectoryEntry[];
}

export interface MailingListDirectory {
  ready: boolean;
  domain: string | null;
  nodes: MailingListDirectoryNode[];
}

/** Ce que l'archiveur de Mailman pousse pour un message accepté par une liste. */
export class ArchiveMessageDto {
  @ApiProperty({ example: 'alegria-logistique', description: 'Liste, partie locale ou adresse' })
  list!: string;

  @ApiProperty({ example: '<abc@listes.example>' })
  messageId!: string;

  @ApiPropertyOptional({ example: '<def@listes.example>' })
  inReplyTo?: string;

  @ApiProperty({ example: 'Rangement du matériel' })
  subject!: string;

  @ApiProperty({ example: 'benevole@example.test' })
  from!: string;

  @ApiPropertyOptional({ example: 'Camille Martin' })
  fromName?: string;

  @ApiProperty({ example: '2026-12-29T09:00:00Z' })
  date!: string;

  @ApiProperty({ description: 'Corps texte du message, sans pièce jointe' })
  body!: string;

  @ApiPropertyOptional({ type: [String], example: ['plan.pdf'] })
  attachments?: string[];
}

export interface MailingListArchiveThread {
  threadId: string;
  subject: string;
  lastAt: string;
  count: number;
  lastFrom: string;
}

export interface MailingListArchiveMessage {
  messageId: string;
  from: string;
  fromName: string | null;
  subject: string;
  sentAt: string;
  body: string;
  attachments: string[];
}
