import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

export type OrganizationNodeOption = {
  code: string;
  label: string;
  kind: string;
  parentCode: string | null;
};

type Row = { node: OrganizationNodeOption; depth: number; hasChildren: boolean };

const KIND_ORDER: Record<string, number> = {
  COPIL: 0,
  COMMISSION: 1,
  SUB_COMMISSION: 2,
  TEAM: 3,
};

const KIND_LABELS: Record<string, string> = {
  COPIL: 'COPIL',
  COMMISSION: 'Commission',
  SUB_COMMISSION: 'Sous-commission',
  TEAM: 'Équipe',
};

/**
 * Arbre des commissions et sous-commissions, réutilisable dans les formulaires.
 *
 * Même présentation que l'organigramme de la page des listes : chaque sous-commission
 * est visiblement rattachée à sa commission, avec un trait de guide et un repli.
 * Le composant ne décide de rien : il affiche la sélection qu'on lui donne et signale
 * le nœud cliqué. C'est l'appelant qui choisit (sélection unique ou bascule multiple).
 */
@Component({
  selector: 'app-organization-node-tree',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="org-tree" role="tree" [attr.aria-label]="label()">
      @for (row of rows(); track row.node.code) {
        <li role="none">
          <div class="org-tree-row" [style.padding-inline-start.rem]="0.35 + row.depth * 1.1">
            @if (row.hasChildren) {
              <button
                type="button"
                class="org-tree-twisty"
                [attr.aria-expanded]="!isCollapsed(row.node.code)"
                [attr.aria-label]="
                  (isCollapsed(row.node.code) ? 'Déplier ' : 'Replier ') + row.node.label
                "
                (click)="toggle(row.node.code)"
              >
                {{ isCollapsed(row.node.code) ? '▸' : '▾' }}
              </button>
            } @else {
              <span class="org-tree-twisty" aria-hidden="true"></span>
            }
            <button
              type="button"
              class="org-tree-node"
              role="treeitem"
              [attr.aria-level]="row.depth + 1"
              [attr.aria-selected]="isSelected(row.node.code)"
              [class.is-selected]="isSelected(row.node.code)"
              (click)="pick(row.node.code)"
            >
              <span class="org-tree-kind">{{ kindLabel(row.node.kind) }}</span>
              <span class="org-tree-label">{{ row.node.label }}</span>
            </button>
          </div>
        </li>
      }
      @if (!rows().length) {
        <li role="none" class="org-tree-empty">Aucune commission enregistrée.</li>
      }
    </ul>
  `,
  styles: [
    `
      .org-tree {
        list-style: none;
        margin: 0;
        padding: 0;
        max-height: 22rem;
        overflow: auto;
      }
      .org-tree-row {
        display: flex;
        align-items: center;
        gap: 0.15rem;
      }
      .org-tree-twisty {
        flex: 0 0 1.5rem;
        min-height: 2.25rem;
        background: none;
        border: 0;
        color: inherit;
        cursor: pointer;
        font: inherit;
      }
      .org-tree-node {
        flex: 1 1 auto;
        display: flex;
        align-items: baseline;
        gap: 0.5rem;
        min-height: 2.25rem;
        padding: 0.25rem 0.5rem;
        background: none;
        border: 0;
        border-inline-start: 2px solid transparent;
        color: inherit;
        cursor: pointer;
        font: inherit;
        text-align: start;
        white-space: normal;
      }
      .org-tree-node:hover {
        background: var(--tui-background-neutral-1);
      }
      .org-tree-node.is-selected {
        border-inline-start-color: var(--tui-text-action);
        background: var(--tui-background-neutral-1);
        color: var(--tui-text-action);
        font-weight: 600;
      }
      .org-tree-node:focus-visible {
        outline: 2px solid var(--tui-text-action);
        outline-offset: -2px;
      }
      .org-tree-kind {
        flex: 0 0 auto;
        font-size: 0.75rem;
        text-transform: uppercase;
        letter-spacing: 0.02em;
        opacity: 0.65;
      }
      .org-tree-empty {
        padding: 0.5rem;
        opacity: 0.7;
      }
    `,
  ],
})
export class OrganizationNodeTreeComponent {
  readonly nodes = input<readonly OrganizationNodeOption[]>([]);
  /** Codes des nœuds sélectionnés : un seul pour une sélection unique, plusieurs pour une bascule. */
  readonly selected = input<readonly string[]>([]);
  readonly label = input('Commissions et sous-commissions');
  readonly picked = output<string>();

  private readonly collapsed = signal<ReadonlySet<string>>(new Set());

  protected readonly rows = computed<Row[]>(() => {
    const nodes = this.nodes();
    const known = new Set(nodes.map((node) => node.code));
    const children = new Map<string | null, OrganizationNodeOption[]>();
    for (const node of nodes) {
      const parent = node.parentCode && known.has(node.parentCode) ? node.parentCode : null;
      const branch = children.get(parent) ?? [];
      branch.push(node);
      children.set(parent, branch);
    }
    for (const branch of children.values()) {
      branch.sort(
        (a, b) =>
          (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9) ||
          a.label.localeCompare(b.label, 'fr'),
      );
    }
    const collapsed = this.collapsed();
    const rows: Row[] = [];
    const walk = (parent: string | null, depth: number): void => {
      for (const node of children.get(parent) ?? []) {
        const branch = children.get(node.code) ?? [];
        rows.push({ node, depth, hasChildren: branch.length > 0 });
        if (branch.length && !collapsed.has(node.code)) walk(node.code, depth + 1);
      }
    };
    walk(null, 0);
    return rows;
  });

  protected isCollapsed(code: string): boolean {
    return this.collapsed().has(code);
  }

  protected toggle(code: string): void {
    this.collapsed.update((current) => {
      const next = new Set(current);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }

  protected isSelected(code: string): boolean {
    return this.selected().includes(code);
  }

  protected pick(code: string): void {
    this.picked.emit(code);
  }

  protected kindLabel(kind: string): string {
    return KIND_LABELS[kind] ?? '';
  }
}
