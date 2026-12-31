# SKILL.md — Livrer une fonctionnalité (Alegria)

## Description

À lire avant toute intervention sur le dépôt : préparer une fonctionnalité, la fusionner, la déployer en préproduction puis en production, revenir en arrière, ou rapprocher `main` et `prod`.

Ce skill décrit **ce qu'il faut faire** et **où en est réellement le pipeline**. Chaque étape porte son état vérifié. Une étape marquée « ne fonctionne pas encore » ne doit pas être décrite comme faite.

Règles de fond : `docs/regles-de-travail.md`. Contrôle automatique : `.github/workflows/garde-alignement.yml`.

## Le cycle voulu

Énoncé par Emmanuel le 30/12/2026 (18:14 et 18:17) :

1. Une branche par fonctionnalité, testable sur Render.
2. Branche bonne → fusion sur `main`. `main` déploie une version de test sur Render, **avec re-seed des données**.
3. Préproduction sur le serveur : base **non remise à zéro**, **migrations de données jouées**.
4. Si c'est bon → release en prod : fusion sur `prod`, déploiement en prod, **données conservées**, migrations jouées.
5. **Chaque push sur `prod` déploie la production automatiquement.**
6. **Seule une PR venant de `main` peut être fusionnée dans `prod`.**
7. Prod et préprod ont la même mécanique : même type de base, mêmes réglages, même déploiement. Chacune ses données. Seul écart admis : ce qui n'est pas encore livré en prod.

## État réel du pipeline (vérifié le 30/12/2026 à 18:16)

| Étape | État |
| --- | --- |
| Preview Render par branche de feature | **Ne fonctionne pas encore.** `pr-previews.yml` se déclenche mais tous les lancements récents échouent au démarrage, sans job. Seul le balayage au push sur `main` marche encore. En réparation. |
| `main` → Render de test | **Partiel.** `render.yaml` déploie `intranet-allegria-api-demo` avec `npm run db:migrate`, mais **aucun re-seed** n'est joué. En réparation. |
| `main` → préproduction serveur | **Partiel et manuel.** `main` construit et publie les images, ne déploie rien. La préprod ne change que par un lancement manuel de `alegria-preprod-served-deploy.yml` (stage puis switch), qui joue bien les migrations. Doit devenir automatique. |
| Release → production | **Fonctionne.** Publication des images au push sur `prod`, puis opération via le formulaire. Le déploiement automatique au push sur `prod` est en cours d'ajout. |
| Même base entre prod et préprod | **Non** : deux projets Neon distincts (`ep-falling-boat-bhax47ko` pour la préprod, `ep-gentle-dawn-bhqub7pb` pour la prod). Ce qui doit être identique : le schéma, les migrations et les réglages, pas les données. |

## Procédure — préparer une fonctionnalité

1. Partir de `main`, une branche par sujet (`feat/…`, `fix/…`).
2. Ouvrir une PR vers `main`. Le job `verify` doit être vert (lint, build, tests).
3. Une preview Render doit être disponible pour tester sans toucher la préprod. **Tant que les previews sont cassées, ne pas promettre de preview : tester localement et le dire.**
4. Tester à la taille d'un téléphone.

## Procédure — livrer

1. Fusion sur `main` (Emmanuel fusionne).
2. Vérifier le déploiement Render de test et le re-seed. **Tant que le re-seed n'est pas automatique, le dire.**
3. Déployer en préprod : `alegria-preprod-served-deploy.yml`, `stage` puis `switch`. Les migrations sont jouées, les données conservées.
4. Faire valider par Emmanuel sur la préprod, à la taille d'un téléphone.
5. Release : une PR de `main` vers `prod`, fusionnée par Emmanuel. Le push sur `prod` publie et déploie.
6. Vérifier après coup : `/ping.txt` et `/api/ping` répondent, `/api/db-status` est `healthy`.

## Procédure — revenir en arrière

1. Le formulaire de production reste en place, inchangé : il porte le retour à la version précédente.
2. Après un retour arrière, vérifier les trois fronts (intranet, site, mobile) et l'API.

## Procédure — rapprocher `main` et `prod`

1. **Lister les changements présents d'un seul côté**, fichier par fichier, avec la fonctionnalité concernée. Cette liste va dans la description de la PR.
2. Ne rien écraser sans l'avoir vu et décidé.
3. **Ne jamais remplacer l'arbre d'une branche par celui de l'autre.** Pas de fusion « arbre gardé de … » : la CI refuse désormais un commit qui porte cette marque.
4. Reporter chaque changement un par un, avec ses tests.
5. Vérifier après fusion que le contenu attendu est bien dans l'arbre (pas seulement dans l'historique : un commit peut être ancêtre d'une branche sans que son contenu y soit encore — c'est exactement ce qui a fait disparaître les commissions le 30/12).

## Déploiement : Ansible, et tout depuis GitHub comme cible

Toute mise en préproduction et toute mise en production passent par Ansible. Pas de script maison en parallèle, pas de réglage posé à la main sur le serveur, pas de nouvel outil de déploiement sans l'accord explicite d'Emmanuel.

**« Tout depuis GitHub » est la cible, pas la règle du jour** (ses mots, 30/12 18:32) : une fois tout installé et configuré, on doit pouvoir **tout relancer et tout réinstaller en une seule commande GitHub**. Tant que ce n'est pas bien défini, agir directement sur le serveur est permis — en le lui disant, et en faisant entrer l'action dans le code Ansible pour qu'elle ne reste pas manuelle.

**La production ne respecte pas encore cette règle** (30/12) : publier, c'est `vps-production.yml` pour les images, puis le formulaire de production, qui envoie une commande à un compte SSH à commande forcée et à `broker.py` (docker compose et Caddy). La préproduction servie joue déjà des playbooks Ansible. Ne pas présenter la production comme « déployée par Ansible » tant que ce n'est pas vrai.

## Définition de « terminé »

Fusionné sur `main`, déployé en préprod, testé à la taille d'un téléphone, validé par Emmanuel. Avant : « en cours ».

## À ne jamais faire

- Dire « prêt » sans avoir rejoué installation, publication et retour arrière.
- Fusionner autre chose qu'une PR de `main` dans `prod`.
- Pousser directement sur `prod` ou sur `main`.
- Toucher au formulaire de production sans l'accord d'Emmanuel.
- Laisser tourner plus d'une préprod, d'une prod et de la prod précédente : un déploiement doit supprimer le reste.
- Écrire un réglage ou un secret à la main sur le serveur : ils viennent du déploiement.
