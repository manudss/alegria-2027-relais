# Plan : les apps externes sous Ansible, avec le SSO Better Auth

État au 1er janvier 2027, 00:45. Ce document décrit ce qui tourne aujourd'hui, ce que chaque rôle Ansible doit faire, et dans quel ordre. Il ne remplace pas les invariants de `deploy/ovh-tools-isolated/README.md` ni la recette de `docs/testing/ovh-tools-sso.md` : il les met en œuvre.

## 1. Constat

Quatre piles tournent sur le VPS, chacune démarrée à la main depuis `/opt`, sans playbook :

| App | Projet compose | Conteneurs | Image | Fichiers sur le serveur |
| --- | --- | --- | --- | --- |
| Nextcloud | `alegria-cloud` | web, postgres, redis | `nextcloud:35.0.4-apache`, `postgres:17.12-bookworm`, `redis:8.8.6-trixie` | `/opt/alegria-cloud` (compose, bootstrap.compose, cloud.py, apache-pilot.conf, php-pilot.ini, cron systemd) |
| Jitsi | `alegria-visio-pilot` | web, prosody, jicofo, jvb | `ghcr.io/jitsi/*:stable-11653` épinglées par digest | `/opt/alegria-visio` (vendor/docker-compose.yml, pilot.compose.yml, pilot.py) |
| Mailpit | `alegria-mailpit` | capture, mx | `axllent/mailpit:v1.35.1` | `/opt/alegria-mailpit` (compose, smtp.yml, smtp-control.py, smtp-probe.py, sync-tls.py) |
| Mailman | `alegria-target-mailman` | core, database | `maxking/mailman-core` et postgres, épinglées par digest | `/opt/alegria-managed/mailman` (compose, core.env, database.env, mailman-config.sh, mailman.cfg, render_profiles.py) |

Une seule version de chaque app est en service, et aucun conteneur arrêté ne traîne. Les images en `<none>` sont celles que compose a tirées par digest puis retaguées : elles sont en usage.

Ce qui manque, c'est l'installation et la configuration par Ansible : aujourd'hui rien de tout cela n'est reproductible depuis le dépôt. Les seuls playbooks outils existants concernent Mailman (`deploy/ansible/mailman*.yml`).

## 2. Objectif

1. Chaque app s'installe, se configure et se réinstalle par un playbook du dépôt, sans étape manuelle sur le serveur.
2. Chaque app s'authentifie par le SSO Better Auth, avec les invariants ci-dessous.
3. Une seule version de chaque app en service ; les anciennes images et les fichiers orphelins sont nettoyés par le playbook.
4. Les drapeaux d'exposition restent à false tant que la recette de l'outil n'est pas faite.

## 3. Découpage en rôles

Un rôle par app, plus un rôle commun. Tous écrivent sous `/opt/alegria-tools/<app>/`, jamais dans les répertoires actuels : la bascule se fait par changement de projet compose, ce qui laisse l'ancien intact pour le retour arrière.

- `tools_common` : utilisateur de service, réseaux Docker internes, répertoires, `docker compose` épinglé, journaux bornés, TLS et renouvellement, politiques `no-new-privileges`.
- `tools_nextcloud` : Nextcloud 35.0.4 + postgres + redis ; `user_oidc` 8.13.0 patché (le patch du dépôt), binding `0600` hors racine web, `auto_provision=false`, politique synchrone ; cron système.
- `tools_jitsi` : pile stable-11653 épinglée par digest ; `ENABLE_AUTH=1`, `AUTH_TYPE=jwt`, `JWT_ALLOW_EMPTY=0`, `JWT_ENABLE_DOMAIN_VERIFICATION=1`, `JWT_ACCEPTED_ISSUERS`/`AUDIENCES` exacts, `ENABLE_GUESTS=0`, `token_affiliation` dans `XMPP_MUC_MODULES` ; `ALEGRIA_JITSI_JWT_SUBJECT` épinglé côté intranet, jeton 90 s.
- `tools_mailpit` : Mailpit 1.35.1 (capture et mx), passerelle Caddy 2.11.9 avec OIDC, `MAILPIT_BROWSER_UPSTREAM_AUTHORIZATION` injecté côté service, Send API fermée côté navigateur, SMTP hors passerelle.
- `tools_mailman` : reprendre `mailman.yml` existant, y ajouter le SSO et le rendre idempotent avec le reste.
- `tools_cleanup` : images non servies, volumes orphelins, fichiers de l'ancienne disposition, une fois la bascule faite.

Chaque rôle prend ses secrets par fichiers (jamais en clair dans le dépôt ni dans les journaux), sur le modèle de `runtime.env` de la production.

## 4. Invariants SSO (à ne pas négocier)

- Aucun droit implicite : un compte Alegria actif lié par issuer/subject, plus une ligne explicite dans `team_tool_access`. Rien d'autre n'ouvre l'accès.
- Jamais de lien déduit d'un email : l'email sert à informer, jamais à autoriser.
- Refus en fermé : sans ligne d'habilitation, l'accès est refusé, pas « par défaut ».
- Un secret d'habilitation distinct par outil côté API.
- Les endpoints de l'outil répondent 404 tant que le drapeau de l'outil n'est pas à true.

## 5. Ordre de mise en œuvre

1. `tools_common` et l'inventaire : un playbook qui ne fait que constater (aucune écriture), pour vérifier que le rôle voit bien l'existant.
2. Mailpit d'abord : c'est le plus petit, il a déjà sa passerelle et sa recette, et il ne porte aucun média.
3. Jitsi ensuite : la pile est épinglée, la recette demande deux navigateurs réels et un test média.
4. Nextcloud en dernier : c'est le seul qui touche des données utilisateur et des identifiants natifs.
5. Mailman à la fin, en réutilisant l'existant.
6. `tools_cleanup` seulement quand les quatre piles sont servies par Ansible.

Chaque bascule : recette de l'outil, puis drapeau à true, puis vérification à l'écran. Un drapeau par outil, jamais deux à la fois.

## 6. Retour arrière

L'ancien projet compose reste en place jusqu'à la recette validée. Le retour arrière est un `docker compose up` de l'ancien projet et la remise du drapeau à false. Aucune donnée n'est supprimée avant que la nouvelle pile ait servi et que la copie `backup-avant-sso-20261227` ne soit plus utile (expiration le 3 janvier).

## 7. Ce qui reste à décider

- Fenêtre de bascule pour Nextcloud (données utilisateur) : cette nuit ou une fenêtre dédiée.
- Mailpit `capture` et `mx` : deux rôles distincts de la même app, à garder ou à fusionner.
- Mailman : le SSO s'ajoute-t-il au core existant, ou passe-t-il par une passerelle comme Mailpit ?

## 8. Décisions prises (1er janvier, 00:41)

- **Mailpit** : on garde les deux rôles, capture et mx. Ce ne sont pas des doublons, ils ont des fonctions distinctes. Pas de fusion.
- **Mailman** : le SSO passe par une passerelle, comme Mailpit. Mailman core ne parle pas Better Auth ; on reste sur le motif déjà en place.
- **Nextcloud** : aucune bascule de données cette nuit. Le rôle s'écrit, se recette à blanc, tout est préparé ; la bascule attend le feu vert, dans le rapport du matin. Pendant le rodage on casse sans demander, mais pas une migration de données réelles sans surveillance.

Programme de la nuit : Mailpit, Jitsi, préparation Nextcloud sans bascule, Mailman en passerelle.

## 9. Spécification du rôle `tools_mailpit` (à écrire)

Source : `/opt/alegria-mailpit/{compose.yml,smtp.yml}` sur le serveur, copie de référence dans `compose-actuels.txt`.

Ce que le rôle doit produire, à l'identique fonctionnellement :

- **Deux services, jamais fusionnés** (décision du 1er janvier) : `capture` (bac à sable de test, UI sur 127.0.0.1:18085, SMTP local 1025, base sqlite `/data/capture.sqlite`) et `mx` (bord d'entrée, SMTP 0.0.0.0:1025 relayé vers la poignée de main interne, base `/data/edge.sqlite`).
- **Image** : `axllent/mailpit:v1.35.1@sha256:1f1a1099…`, épinglée par digest dans les defaults, jamais un tag flottant.
- **Durcissement** (déjà en place, à conserver tel quel) : `read_only`, `cap_drop: [ALL]`, `no-new-privileges`, `user 10485:10485`, `pids_limit 64`, tmpfs `/tmp` borné, cpus 0.25, mem 192m, journaux bornés 5m×2.
- **Volumes** : `/var/lib/alegria-mailpit/{data,edge,auth,tls}` créés par le rôle, propriété de l'UID du conteneur pour les données, lecture seule pour `auth` et `tls`.
- **Authentification native** : `web.htpasswd` (UI), `smtp.htpasswd` (SMTP), `edge-handoff.yaml` (relais). Générés par le rôle à partir de secrets fournis, jamais en clair dans le dépôt.
- **TLS** : certificats dans `/var/lib/alegria-mailpit/tls/current`, renouvellement hors rôle (déjà fait par `sync-tls.py`), le rôle vérifie seulement la présence et la date.
- **Passerelle SSO** : `gate.mjs` et `identity.mjs` du dépôt (`deploy/ovh-tools-isolated/mailpit/`), `Caddyfile.example` comme modèle, `MAILPIT_BROWSER_UPSTREAM_AUTHORIZATION` injecté côté service, Send API fermée côté navigateur, SMTP jamais routé par la passerelle.
- **Ordre des tâches** : répertoires → secrets → compose rendu → `docker compose up -d` → attente de santé → vérification que l'UI répond en boucle locale et que le SMTP accepte une connexion.
- **Idempotence** : un second passage ne doit rien changer (même digest, mêmes fichiers), et le rôle ne touche jamais à `/opt/alegria-mailpit` tant que la nouvelle disposition n'est pas servie.
