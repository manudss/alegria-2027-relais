import { describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { buildPeriods, NeonActivityService, NeonSample } from './neon-activity.service';

const sample = (at: string, state: NeonSample['state']): NeonSample => ({
  at,
  state,
  lastActiveAt: null,
  suspendedAt: null,
});

describe('buildPeriods', () => {
  it('prolonge chaque releve jusqu au suivant et fusionne les etats identiques', () => {
    const samples = [
      sample('2026-12-30T08:00:00.000Z', 'active'),
      sample('2026-12-30T08:05:00.000Z', 'active'),
      sample('2026-12-30T08:10:00.000Z', 'idle'),
    ];

    const { periods, activeSeconds, idleSeconds } = buildPeriods(samples, new Date('2026-12-30T08:12:00.000Z'));

    expect(periods).toEqual([
      { from: '2026-12-30T08:00:00.000Z', to: '2026-12-30T08:10:00.000Z', state: 'active' },
      { from: '2026-12-30T08:10:00.000Z', to: '2026-12-30T08:12:00.000Z', state: 'idle' },
    ]);
    expect(activeSeconds).toBe(600);
    expect(idleSeconds).toBe(120);
  });

  it('ne compte rien quand il n y a aucun releve', () => {
    expect(buildPeriods([], new Date('2026-12-30T08:12:00.000Z'))).toEqual({
      periods: [],
      activeSeconds: 0,
      idleSeconds: 0,
    });
  });

  it('ignore un releve dont l horodatage est illisible', () => {
    const { periods, activeSeconds } = buildPeriods(
      [sample('pas-une-date', 'active'), sample('2026-12-30T08:10:00.000Z', 'active')],
      new Date('2026-12-30T08:15:00.000Z'),
    );

    expect(periods).toHaveLength(1);
    expect(activeSeconds).toBe(300);
  });
});

describe('NeonActivityService', () => {
  it('se replie sur un repertoire temporaire quand le fichier configure est inutilisable', async () => {
    const config = new ConfigService({
      NEON_API_KEY: 'cle-de-test-0123456789',
      NEON_PROJECT_ID: 'projet-de-test',
      NEON_ENDPOINT_ID: 'ep-de-test',
      NEON_ACTIVITY_FILE: '/dev/null/neon-activity.jsonl',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ endpoint: { current_state: 'active', last_active: null, suspended_at: null } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );

    try {
      const service = new NeonActivityService(config);
      const releve = await service.poll(new Date('2026-12-30T10:00:00.000Z'));
      expect(releve).not.toBeNull();

      const resume = await service.summary(24, new Date('2026-12-30T10:01:00.000Z'));
      expect(resume.file).not.toBe('/dev/null/neon-activity.jsonl');
      expect(resume.samples).toBeGreaterThanOrEqual(1);
      expect(resume.lastError).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
