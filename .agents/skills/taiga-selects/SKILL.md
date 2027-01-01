# SKILL.md — Listes déroulantes (Taiga UI)

## Description

À lire avant d'écrire ou de toucher un champ de choix dans `apps/web` : liste déroulante, sélecteur de personne, de commission, de rôle, de statut.

Règle, demandée par Emmanuel le 1/1/2027 : **aucun `<select>` natif**. Toute liste déroulante est un composant Taiga UI, pour que l'application ait un seul style de champ. Un select natif se reconnaît à l'œil : bordure du navigateur, flèche système, hauteur différente des autres champs, liste blanche sur mobile.

## Les deux formes autorisées

### 1. `app-select-field` — la forme par défaut

Le composant du projet (`apps/web/src/app/shared/select-field.component.ts`). Il porte le libellé, la valeur, les options, et accepte des logos devant les libellés.

```html
<app-select-field
  label="Commission de rattachement"
  icon="@tui.network"
  testId="commission-rattachement"
  placeholder="Choisir…"
  [options]="parentSelectOptions()"
  [value]="model().parentTeamId ?? 0"
  (valueChange)="setParent($event || null)"
/>
```

```ts
import { SelectFieldComponent, SelectOption } from '../../shared/select-field.component';

@Component({
  imports: [SelectFieldComponent, ...SHARED_IMPORTS],
})
export class MaPage {
  readonly parentSelectOptions = computed<readonly SelectOption<number>[]>(() =>
    this.parentOptions().map((option) => ({ value: option.id, label: option.name })),
  );
}
```

Options utiles : `label` (obligatoire), `options`, `value`, `placeholder`, `icon` (nom d'icône Taiga, `@tui.user`), `testId`, `disabled`, `searchable` (champ à saisie filtrante, pour les longues listes de personnes).

### 2. `<select tuiSelect [items]>` — dans un champ compact

Quand le champ vit dans une barre de filtres ou une ligne de tableau, et qu'il n'y a pas de libellé flottant à afficher. C'est la forme Taiga d'origine, déjà utilisée par `delegation-detail.html` et `data-table.html`.

```html
<tui-textfield tuiChevron [stringify]="stringifyRole">
  <label tuiLabel for="role-filter">Rôle</label>
  <select
    tuiSelect
    id="role-filter"
    [items]="roleOptions"
    [ngModel]="roleFilter()"
    (ngModelChange)="roleFilter.set($event ?? 'ALL')"
    name="role-filter"
  ></select>
</tui-textfield>
```

`tuiSelect` est ce qui fait la différence : un `<select>` **sans** cet attribut reste un select natif et sera refusé par la garde.

## Pièges connus

- **Valeur absente des options** : le champ s'affiche vide et montre le `placeholder`. C'est voulu pour « rien de choisi ». Ne pas mettre `null` comme valeur d'option : Taiga le traite comme « pas de valeur ». Utiliser une sentinelle explicite (`'HORS'`, `0`) et la traduire dans le `(valueChange)`.
- **Libellé flottant** : `app-select-field` porte déjà le correctif de flottement du libellé (Taiga 5.16 ne le fait que si le `<label>` suit le champ). Ne pas remettre un `<label>` autour du composant : il doublerait le libellé.
- **Options stables** : passer un `computed`, pas un tableau recréé à chaque détection de changement, sinon la liste se reconstruit à chaque frappe.
- **`searchable`** pour les listes longues (bénévoles, participants) ; sans lui, une liste de 300 entrées est inutilisable au doigt.
- **Accessibilité** : `app-select-field` pose `aria-label` à partir de `label`. Un champ sans libellé visible n'a pas sa place ici.

## Convertir un select natif

1. Remplacer la balise par `app-select-field` (ou `tuiSelect` en champ compact) ; supprimer le `<label class="field-block"><span class="field-label">…` qui l'entourait.
2. Remplacer les `<option>` par un tableau `SelectOption<T>[]` dans le composant, typé.
3. Adapter le gestionnaire : il reçoit la valeur (`number`, `string`, `null`), plus l'événement DOM. Supprimer les `$any($event.target).value` et les `+value`.
4. Ajouter `SelectFieldComponent` aux `imports` du composant.
5. Retirer le fichier de `SELECTS_DEBT` dans `scripts/check-taiga-selects.mjs`.
6. Vérifier à la taille d'un téléphone : c'est là que le select natif se voyait.

## La garde

`scripts/check-taiga-selects.mjs` cherche les `<select>` sans `tuiSelect` dans `apps/web/src` (hors `*.spec.ts` et hors commentaires). `scripts/check-taiga-selects.test.mjs` le fait tourner dans la CI et refuse :

- un fichier qui porte un select natif sans être dans `SELECTS_DEBT` (nouvelle dette) ;
- une entrée de `SELECTS_DEBT` devenue inutile (dette remboursée mais liste pas mise à jour).

La liste ne peut donc que diminuer. Lancer la vérification à la main :

```bash
node scripts/check-taiga-selects.mjs
```

## Où regarder

- Composant : `apps/web/src/app/shared/select-field.component.ts` (et son test).
- Exemples soignés : `features/consignes-docs/consignes-docs-manage.html`, `features/volunteer-teams/volunteer-teams.html`, `features/delegations/delegation-detail.html`.
