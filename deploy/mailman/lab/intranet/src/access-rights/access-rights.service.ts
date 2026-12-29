// Doublure de AccessRightsService pour la recette Mailman isolee.
//
// Le controleur des equipes de benevoles borne ses ecritures de rattachement avec ce service.
// La recette ne verifie pas les droits (la garde d authentification du banc est un simple
// jeton fixe) : la doublure accorde donc la portee « toutes les commissions » et n enumere
// aucune commission propre.
import { Injectable } from '@nestjs/common';

export type AccessGrant = { level?: string; scope?: string };

@Injectable()
export class AccessRightsService {
  async effective(_userId: number, _roles: string[]): Promise<Record<string, AccessGrant>> {
    return { OPERATIONAL_TEAMS: { level: 'MODIFY', scope: 'ALL' } };
  }

  async responsableTeamIds(_userId: number): Promise<number[]> {
    return [];
  }
}
