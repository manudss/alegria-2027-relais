# Passer la production sous Ansible

Décision d'Emmanuel, 30 décembre 2026 : un seul déploiement Ansible pour la préprod et la prod, le script maison abandonné, le formulaire de production inchangé, et la possibilité de tout réinstaller et relancer depuis GitHub en une commande.

**Bascule faite le 31 décembre 2026** : la production tourne par `prod-release.yml`, et le broker a été retiré du dépôt. Ce document garde la trace du raisonnement ; ce qui reste vrai du chemin est décrit dans `deploy/production/release-cycle/README.md`.

## Ce qui est déjà vrai

- La préprod est entièrement automatique : CI verte sur `main` → publication des images par digest → relais → déploiement servi (migrations, candidat, bascule, retrait de l'ancien). Prouvé le 30 décembre sur `cfac277c`.
- Les playbooks Ansible de la préprod existent et tournent en production de service : `preprod-served-{migrate,candidate,candidate-start,switch,candidate-prune,port,verify,rollback}.yml`.
- Le lint et la vérification de syntaxe sont obligatoires sur chaque PR qui touche `deploy/ansible`.
- La production est pilotée par le formulaire, qui joue `prod-release.yml` sur l'hôte (bascule du 31 décembre 2026).

## Ce que la cible doit couvrir

Tout ce qui tourne aujourd'hui et qui doit revenir sur un hôte vierge :

- Alegria préprod servie (un seul candidat) et Alegria production (deux slots) ;
- Nextcloud, Visio, Mailpit, Mailman ;
- les routes Caddy, les certificats, les fichiers d'environnement root `0600`.

Restent hors périmètre, en attente de sa décision de suppression : les anciennes préprod isolées et les services de recette (`18081`, `18089`, `18092`).

## Correspondance opération par opération

| Aujourd'hui (`vps-production-operations.yml` → broker) | Cible Ansible | Ce qui ne change pas |
| --- | --- | --- |
| `status` | `prod-status.yml` en lecture seule | reçu d'état publié en artefact |
| `probe` | `prod-probe.yml` en lecture seule | verdict de sortie réseau 25/587/443 |
| `prepare` | `prod-prepare.yml` : migrations puis paire privée sur le slot libre | publication du SHA en tête de `prod` exigée |
| `validate` | `prod-validate.yml` : santé, trois fronts, bundles, origines, Swagger fermé | passage distinct obligatoire avant activation |
| `activate` | `prod-activate.yml` : bascule des trois amonts, sonde, retour arrière si échec | Caddy sauvegardé avant écriture, autres services intacts |
| `rollback` | `prod-rollback.yml` : restaure la copie Caddy et le slot précédent | slot précédent attesté exigé |
| `deploy` | enchaînement des trois dans un seul lancement | arrêt au premier refus |

Le formulaire `alegria-production-neon`/`vps-production-operations.yml` garde son nom, ses champs et son emplacement. Il appellera les playbooks au lieu du broker ; il ne change pas de forme.

## Rôles partagés préprod / prod

Quatre rôles, les mêmes des deux côtés, seules les variables changent :

1. `alegria_runtime` : conteneur d'API, environnement, santé, deux slots côté prod et un côté préprod.
2. `alegria_database` : migrations par image épinglée, droits du rôle applicatif, preuve de migration.
3. `alegria_routes` : fragment Caddy, bascule, sauvegarde, rechargement, contrôle des trois hôtes.
4. `alegria_mail` : Mailpit et Mailman (déjà partiellement en rôle `mailman_stack`).

Ce que la préprod utilise aujourd'hui en playbooks procéduraux devient ces rôles, avec les mêmes gestes : la préprod est le banc d'essai de la prod, pas un chemin parallèle.

## Mode `--check`, exigé dès le premier rôle

Aucun playbook n'utilise aujourd'hui le mode `--check`. La cible : chaque rôle doit pouvoir annoncer ce qu'il changerait sans rien changer.

Cela impose de convertir les étapes `script`/`shell` en modules déclaratifs (`copy`, `template`, `file`, `docker_container`, `community.docker.docker_compose_v2`) là où c'est possible, et de marquer explicitement `check_mode: false` sur les rares gestes qui n'ont pas de sens à blanc, avec un commentaire qui dit pourquoi.

Critère de sortie : sur la préprod, `--check --diff` sur une version déjà déployée ne propose aucun changement.

## Ordre des incréments

1. **Rôle `alegria_routes`** extrait de `preprod-served-switch.yml` et `preprod-served-rollback.yml`, avec mode `--check`. Prouvé sur la préprod : une bascule réelle, puis un `--check` qui ne propose rien.
2. **Rôle `alegria_runtime`** extrait de `preprod-served-candidate*.yml`, avec les variables de slot.
3. **Rôle `alegria_database`** extrait de `preprod-served-migrate.yml`, avec la preuve de migration conservée.
4. **`prod-*.yml`** écrits à partir des rôles, d'abord lancés à la main sur la préprod avec les variables de prod (deux slots, ports 18090/18091, base de prod en lecture pour les contrôles).
5. **Bascule du formulaire** de production vers les playbooks, sans changer sa forme, après un `status` et un `probe` identiques à ceux du broker.
6. **Réinstallation complète** : un seul lancement GitHub qui rejoue l'installation d'un hôte vierge et le déploiement, mesuré sur une cible jetable.

Chaque incrément est une PR, verte, avec sa preuve. Rien ne part sur la prod sans son accord explicite, et la publication de prod n'est pas touchée par ce chantier.

## Risques identifiés

- Le broker porte des garde-fous que les playbooks doivent reprendre à l'identique : SHA en tête de `prod`, reçu de validation distinct, `expected_active` cohérent, refus d'un rollback sans slot précédent. Un playbook qui les oublie est une régression, pas une simplification.
- Les reçus sont lus par les lancements suivants. Leur forme doit rester stable pendant la transition, sinon un `deploy` en cours de migration lit un état incompréhensible.
- Une conversion en rôles change les chemins de fichiers sur l'hôte. Toute bascule doit se faire sans redémarrer ce qui sert, et être réversible par la copie Caddy.
