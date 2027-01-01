# Règles de travail du dépôt

Ces règles viennent d'une semaine de blocages (23–30 décembre 2026) : installations à moitié faites, fonctionnalités perdues à l'alignement prod/main, « c'est prêt » dit trop tôt. Elles valent pour tout le monde, Instinct compris.

## 1. Un chantier à la fois

Un seul chantier ouvert. On le finit avant d'en ouvrir un autre. Si un chantier est mis en pause, il est dit explicitement, avec ce qui reste à faire.

## 2. Le cycle de livraison

Tel qu'Emmanuel l'a énoncé le 30 décembre 2026 (18:14) :

1. **Plusieurs fonctionnalités en parallèle** : chacune sur sa branche de feature, déployée sur Render. On peut donc travailler sur plusieurs sujets à la fois, séparément.
2. **Branche bonne → fusion sur `main`.** `main` déploie une version de test sur Render, **avec remise à zéro (re-seed) des données**.
3. **Préproduction sur le serveur** : la base de données **n'est pas remise à zéro**, mais **les migrations de données sont jouées**.
4. **Si c'est bon → release en production** : fusion sur la branche de `prod`, puis déploiement en prod. **Les données ne sont pas supprimées, les migrations sont jouées.**
   - **Chaque push sur `prod` déploie la production automatiquement** (30/12 18:17) : plus de déploiement à la main.
   - **Seule une PR venant de `main` peut être fusionnée dans `prod`.** Rien d'autre n'entre dans `prod` : ni une branche de feature, ni un commit poussé directement.
5. **Prod et préprod doivent avoir la même base et être équivalentes**, à la seule différence des changements pas encore livrés en prod.

Ce cycle est la cible. Tout écart entre ce qui est écrit ici et ce que fait réellement le pipeline est un défaut du pipeline, pas une variante acceptable.

Le formulaire de production reste en place, inchangé, pour le retour arrière et les opérations manuelles.

## 3. « Terminé » veut dire fini

Une fonctionnalité est terminée quand, dans cet ordre :

1. elle est fusionnée sur `main` ;
2. elle est déployée en préproduction ;
3. elle a été testée à la taille d'un téléphone (pas seulement sur un écran large) ;
4. Emmanuel l'a essayée et l'a validée.

Avant ces quatre étapes, on dit « en cours », jamais « prêt ».

## 4. Aucun alignement ne se fait à l'aveugle

Avant de rapprocher `prod` et `main` :

1. lister **les changements présents d'un seul côté** (fichier par fichier, avec la fonctionnalité concernée) ;
2. ne rien écraser sans l'avoir vu et décidé ;
3. ne jamais remplacer l'arbre d'une branche par celui de l'autre : on reprend chaque changement à la main.

C'est ce qui a coûté les commissions à la création d'un membre : le 30/12, des fusions « arbre gardé de `main` » ont effacé ce que `prod` avait et que `main` n'avait jamais reçu. Une PR qui contient un tel commit échoue désormais en CI (voir `.github/workflows/garde-alignement.yml`).

### La même perte peut arriver sans alignement

Le 30/12, la sélection des commissions a été perdue une deuxième fois, cette fois **sur `main` seulement** : la PR #285 avait été construite sur un `main` d'avant #276, et sa fusion a remplacé trois fichiers par sa propre version. L'arbre des commissions et `teamIds` ont disparu ; la CI était verte, parce que le diff d'une PR se lit par rapport à la base de la branche, pas par rapport à `main` tel qu'il est le jour de la fusion.

Deux conséquences, toutes deux appliquées :

1. **Avant de fusionner, on se demande si la branche est à jour.** Une branche créée avant la fusion d'une autre PR peut la réécrire : `git fetch` puis comparer `git diff origin/main...HEAD` **et** `git diff origin/main HEAD` (le second montre ce que la branche ferait disparaître de `main`).
2. **Une PR vers `main` qui fait disparaître une ligne ajoutée à `main` dans les sept derniers jours échoue** (`.github/workflows/garde-suppressions.yml`). Pour une suppression voulue, la description de la PR doit contenir « suppression assumée » et dire pourquoi.

## 5. Jamais « prêt » sans avoir rejoué

Annoncer une publication sans l'avoir rejouée en entier, c'est annoncer un espoir. Avant de dire qu'une mise en production est prête : installation à blanc, publication, puis retour arrière, réussis d'affilée.

## 6. Le formulaire de production est gelé

Le formulaire de production ne change plus (voir PR #274). Les opérations passent par les workflows.

## 7. Un seul chemin de déploiement : Ansible

- **Toute mise en production et toute mise en préproduction passent par Ansible.** Aucun script maison en parallèle, pas de réglage posé à la main sur le serveur, pas de nouvel outil de déploiement sans son accord explicite.
- **Tout depuis GitHub est la cible**, pas encore la règle du jour (ses mots, 30/12 18:32) : « une fois tout installé et configuré », on doit pouvoir **tout relancer et tout réinstaller en une seule commande GitHub**. Tant que ce n'est pas bien défini, agir directement est permis — à condition de le lui dire, et que l'action finisse dans le code Ansible.
- **La production passe par Ansible depuis le 31 décembre 2026.** Publier, c'est `vps-production.yml` pour les images, puis le formulaire « Alegria : operer la production » qui joue `deploy/ansible/prod-release.yml` sur l'hôte. Le broker Python et le compte SSH à commande forcée ont été retirés : il ne reste qu'un chemin.

## 8. Un seul jeu d'environnements

- Exactement **une préproduction**, **une production**, plus **la production précédente** gardée pour le retour arrière.
- Un déploiement supprime automatiquement tout ce qui est plus ancien : conteneurs, images et volumes non servis.
- Tout réglage et tout secret sont posés par le déploiement (Ansible), rien à la main sur le serveur.

### Écart connu, non corrigé

Le déploiement de la préproduction servie retire bien l'ancien conteneur candidat, mais pas son répertoire sous `/opt/alegria-managed-neon-preprod` : ils s'accumulent. Le 30/12, six conteneurs puis vingt-trois répertoires et treize images ont été supprimés à la main (34 Go → 16 Go utilisés). À corriger dans le déploiement lui-même.

## 9. Ce qui se vérifie avant de le dire

Une affirmation sur l'état du dépôt, du serveur ou d'une application se vérifie à la source, pas de mémoire. Si ce n'est pas vérifié, on le dit : « je suppose », « je n'ai pas vérifié ».

## 10. Les API vivent dans `apps/api`

Énoncé par Emmanuel le 30/12/2026 à 22:32 : « Les apis doivent être dans la projet apis pas de services externes isolés. »

- **Une API se livre dans `apps/api`**, jamais comme service séparé à côté : pas de petit serveur Node à part, pas de broker à elle, pas de conteneur dédié sur le serveur pour porter une route.
- **Ce qui existe déjà en service isolé se porte dans `apps/api`** avant d'être retiré : on lit ce qu'il fait, on l'écrit dans `apps/api` avec ses tests, on le déploie, et seulement ensuite on supprime le service et son code de déploiement.
- **Toute API lancée comme service séparé se signale**, même ancienne, même à l'arrêt : c'est un écart à corriger, pas une exception tolérée.

## 11. Les listes déroulantes sont des composants Taiga UI

Énoncé par Emmanuel le 1/1/2027 : « il y a des problèmes avec les selects, ils ne sont pas dans le style Taiga UI. Ajoute une skill dans le projet pour expliquer comment l'utiliser et forcer à l'utiliser partout où l'on utilise. »

- **Aucun `<select>` natif** dans `apps/web`. Une liste déroulante est `app-select-field` (la forme par défaut, avec libellé) ou `<select tuiSelect [items]>` dans un champ compact. La recette et les pièges sont dans `.agents/skills/taiga-selects/SKILL.md`.
- **C'est vérifié, pas seulement écrit** : `scripts/check-taiga-selects.mjs` refuse tout select natif hors de la liste de dette, et toute entrée de dette devenue inutile. La liste ne peut que diminuer ; un écran qu'on reprend rembourse sa dette.
- **Convertir fait partie du travail sur l'écran**, pas d'un lot séparé : on ne livre pas une page en laissant ses selects natifs.
