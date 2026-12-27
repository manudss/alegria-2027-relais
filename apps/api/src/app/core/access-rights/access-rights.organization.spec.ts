import { describe, expect, it } from 'vitest';
import { AccessRightsService } from './access-rights.service';

/**
 * Droits hérités d'une commission ou d'une sous-commission : une règle posée sur
 * un nœud d'organigramme s'applique à la personne qui y est rattachée aujourd'hui.
 */
function build(options: { nodes?: string[] } = {}) {
  const calls: { sql: string; params: unknown[] }[] = [];
  const nodes = options.nodes ?? ['ORG_LOGISTIQUE'];
  const ds = {
    query: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (sql.includes('organization_kind IS NOT NULL')) return nodes.map((code) => ({ code }));
      if (sql.includes('FROM access_rules')) {
        const orgCodes = (params[2] ?? []) as string[];
        return orgCodes.includes('ORG_LOGISTIQUE')
          ? [{ subject_kind: 'ORG_NODE', subject_key: 'ORG_LOGISTIQUE', module: 'VOLUNTEERS', level: 'EDIT', scope: 'OWN_TEAM' }]
          : [];
      }
      return [];
    },
  };
  return { svc: new (AccessRightsService as any)(ds) as AccessRightsService, calls };
}

describe('droits par commission', () => {
  it('une règle sur un nœud où la personne est rattachée produit un droit, avec sa provenance', async () => {
    const { svc } = build();
    const effective = await svc.effective(1, ['VOLUNTEERS']);
    expect(effective.VOLUNTEERS).toBeDefined();
    expect(effective.VOLUNTEERS.level).toBe('EDIT');
    expect(effective.VOLUNTEERS.scope).toBe('OWN_TEAM');
    expect(effective.VOLUNTEERS.sources).toContain('ORG_NODE:ORG_LOGISTIQUE');
  });

  it('sans rattachement à un nœud, aucune règle d’organigramme n’est interrogée', async () => {
    const { svc, calls } = build({ nodes: [] });
    const effective = await svc.effective(2, ['VOLUNTEERS']);
    expect(effective.VOLUNTEERS).toBeUndefined();
    const rules = calls.find((c) => c.sql.includes('FROM access_rules'))!;
    expect(rules.sql).toContain("subject_kind = 'ORG_NODE'");
    expect(rules.params[2]).toEqual([]);
  });

  it('la résolution ne retient que les nœuds classés, actifs, et les rattachements en cours', async () => {
    const { svc, calls } = build();
    await svc.organizationCodesForUser(1);
    const query = calls.find((c) => c.sql.includes('organization_kind IS NOT NULL'))!;
    expect(query.sql).toContain('vt."isActive" = true');
    expect(query.sql).toContain('m."startAt" <= CURRENT_DATE');
    expect(query.sql).toContain('m."endAt" >= CURRENT_DATE');
  });
});
