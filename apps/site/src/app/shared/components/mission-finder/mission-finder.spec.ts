import { TestBed } from '@angular/core/testing';
import { MissionFinder } from './mission-finder';
import { volunteerMissions } from '../../../core/content/volunteer-missions.content';

describe('MissionFinder', () => {
  async function render() {
    await TestBed.configureTestingModule({ imports: [MissionFinder] }).compileComponents();
    const fixture = TestBed.createComponent(MissionFinder);
    await fixture.whenStable();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  it('propose une puce par mission, la première sélectionnée', async () => {
    const { root } = await render();
    const chips = root.querySelectorAll('.mf__chip');
    expect(chips.length).toBe(volunteerMissions.length);
    expect(chips[0].getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector('.mf__name')?.textContent).toBe(volunteerMissions[0].label);
  });

  it('affiche la mission choisie et la note de compétences pour les missions qualifiées', async () => {
    const { fixture, root } = await render();
    const index = volunteerMissions.findIndex((m) => m.id === 'sante');
    const chip = root.querySelectorAll<HTMLButtonElement>('.mf__chip')[index];
    chip.click();
    await fixture.whenStable();
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector('.mf__name')?.textContent).toBe(volunteerMissions[index].label);
    expect(root.querySelector('.mf__skill')).not.toBeNull();
  });
});
