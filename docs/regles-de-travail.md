# Règles de travail du dépôt

Ces règles viennent d'une semaine de blocages (23–30 décembre 2026) : installations à moitié faites, fonctionnalités perdues à l'alignement prod/main, « c'est prêt » dit trop tôt. Elles valent pour tout le monde, Instinct compris.

## 1. Un chantier à la fois

Un seul chantier ouvert. On le finit avant d'en ouvrir un autre. Si un chantier est mis en pause, il est dit explicitement, avec ce qui reste à faire.

## 2. « Terminé » veut dire fini

Une fonctionnalité est terminée quand, dans cet ordre :

1. elle est fusionnée sur `main` ;
2. elle est déployée en préproduction ;
3. elle a été testée à la taille d'un téléphone (pas seulement sur un écran large) ;
4. Emmanuel l'a essayée et l'a validée.

Avant ces quatre étapes, on dit « en cours », jamais « prêt ».

## 3. Aucun alignement ne se fait à l'aveugle

Avant de rapprocher `prod` et `main` :

1. lister **les changements présents d'un seul côté** (fichier par fichier, avec la fonctionnalité concernée) ;
2. ne rien écraser sans l'avoir vu et décidé ;
3. ne jamais remplacer l'arbre d'une branche par celui de l'autre : on reprend chaque changement à la main.

C'est ce qui a coûté les commissions à la création d'un membre : le 30/12, des fusions « arbre gardé de `main` » ont effacé ce que `prod` avait et que `main` n'avait jamais reçu. Une PR qui contient un tel commit échoue désormais en CI (voir `.github/workflows/garde-alignement.yml`).

## 4. Jamais « prêt » sans avoir rejoué

Annoncer une publication sans l'avoir rejouée en entier, c'est annoncer un espoir. Avant de dire qu'une mise en production est prête : installation à blanc, publication, puis retour arrière, réussis d'affilée.

## 5. Le formulaire de production est gelé

Le formulaire de production ne change plus (voir PR #274). Les opérations passent par les workflows.

## 6. Un seul jeu d'environnements

- Exactement **une préproduction**, **une production**, plus **la production précédente** gardée pour le retour arrière.
- Un déploiement supprime automatiquement tout ce qui est plus ancien : conteneurs, images et volumes non servis.
- Tout réglage et tout secret sont posés par le déploiement (Ansible), rien à la main sur le serveur.

### Écart connu, non corrigé

Le déploiement de la préproduction servie laisse tourner d'anciens conteneurs candidats (ports 18093 à 18099). Le 30/12, six d'entre eux ont été supprimés à la main pour libérer le disque (84 % → 25 %). À corriger dans le déploiement lui-même.

## 7. Ce qui se vérifie avant de le dire

Une affirmation sur l'état du dépôt, du serveur ou d'une application se vérifie à la source, pas de mémoire. Si ce n'est pas vérifié, on le dit : « je suppose », « je n'ai pas vérifié ».
