import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { volunteerMissions } from '../../../core/content/volunteer-missions.content';

/** Missions pour lesquelles des compétences ou qualifications particulières sont un plus. */
export const SKILLED_MISSIONS = ['logistique', 'securite', 'sante'];

/**
 * « Trouve ta mission » : un clic sur une pastille montre ce que demande la mission.
 * Les pastilles sont des boutons à bascule, la fiche de la mission est annoncée aux
 * lecteurs d'écran à chaque changement.
 */
@Component({
  selector: 'app-mission-finder',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mission-finder.html',
  styleUrl: './mission-finder.scss',
})
export class MissionFinder {
  protected readonly missions = volunteerMissions;
  protected readonly selectedId = signal(volunteerMissions[0].id);
  protected readonly selected = computed(
    () => this.missions.find((m) => m.id === this.selectedId()) ?? this.missions[0],
  );
  protected readonly skilled = computed(() => SKILLED_MISSIONS.includes(this.selectedId()));

  select(id: string): void {
    this.selectedId.set(id);
  }
}
