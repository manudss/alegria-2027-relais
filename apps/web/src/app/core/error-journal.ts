import { Injectable, signal } from '@angular/core';

export type JournalError = {
  status: number;
  /** Adresse appelée, sans paramètres de requête ni fragment. */
  url: string;
  /** Code métier renvoyé par l'API, quand il y en a un. */
  code?: string;
  at: string;
};

const MAX = 3;

/**
 * Les trois dernières erreurs vues par l'écran. Le journal ne garde que le statut, l'adresse et
 * le code : jamais un corps de requête, jamais une donnée de participant ou de famille.
 *
 * Il vit dans la coque, donc il est toujours chargé — c'est le seul morceau du module qui ne
 * dépend pas de l'ouverture du panneau.
 */
@Injectable({ providedIn: 'root' })
export class ErrorJournalService {
  private readonly entries = signal<JournalError[]>([]);
  readonly last = this.entries.asReadonly();

  record(entry: JournalError): void {
    const url = entry.url.split(/[?#]/)[0].slice(0, 300);
    this.entries.update((list) => [...list, { ...entry, url }].slice(-MAX));
  }

  clear(): void {
    this.entries.set([]);
  }
}
