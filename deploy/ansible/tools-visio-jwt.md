# Visio : passer la pile en authentification par jeton Alegria

Objectif : les benevoles ouvrent les salles avec leur compte Alegria (moderateur),
un invite rejoint avec le lien sans compte. C'est le choix d'Emmanuel du 1er
janvier (option 2). Aujourd'hui la pile de rodage fait deja cela, mais avec des
comptes Prosody crees a la main (`pilot.py organizer`) au lieu du SSO Alegria.

## Ordre a respecter

La pile ne doit pas passer en jeton avant que le lanceur de l'intranet ne soit
servi : avec `AUTH_TYPE=jwt`, une salle sans jeton n'a pas de moderateur, donc
personne ne peut plus creer de reunion. Le lanceur vit dans l'application
(`/app-config.json`, `jitsiOrigin` et `jitsiInvitations`), qui est construite
dans l'image : il faut donc une version. Le passage en jeton se fait dans la
meme fenetre que la mise en production qui porte le lanceur.

## Cote API (sans redemarrage)

`tools-visio-api-env.yml` pose les six variables dans le runtime.env :

- `ALEGRIA_JITSI_SSO_ENABLED` : false tant que la pile n'est pas basculee ;
- `ALEGRIA_JITSI_DOMAIN` : `visio.alegria2027.fr` ;
- `ALEGRIA_JITSI_JWT_SUBJECT` : le domaine XMPP de la pile, `meet.jitsi` ici, jamais le nom d'hote public ;
- `ALEGRIA_JITSI_APP_ID` et `ALEGRIA_JITSI_AUDIENCE` : valeurs exactes, sans joker ;
- `ALEGRIA_JITSI_APP_SECRET` : meme secret que `JWT_APP_SECRET` cote Prosody ;
- `ALEGRIA_JITSI_INVITATION_SECRET` : distinct du precedent, pour les codes d'invitation.

L'API signe un jeton HS256 de 90 secondes avec `iss` = identifiant, `aud` =
audience, `sub` = sujet, `room`, et `context.user.moderator` a true pour le
createur. Le jeton n'est jamais journalise.

## Cote pile

La pile de rodage est pilotee par `/opt/alegria-visio/pilot.py`, qui n'est pas
dans le depot. Les reglages a changer dans son dictionnaire `SETTINGS` :

- `AUTH_TYPE` : `internal` -> `jwt` ;
- `JWT_APP_ID`, `JWT_APP_SECRET` : les valeurs posees cote API ;
- `JWT_ACCEPTED_ISSUERS` : `ALEGRIA_JITSI_APP_ID` ;
- `JWT_ACCEPTED_AUDIENCES` : `ALEGRIA_JITSI_AUDIENCE` ;
- `JWT_ALLOW_EMPTY` : `0` (une salle exige un jeton) ;
- `JWT_ENABLE_DOMAIN_VERIFICATION` : `1`, avec `XMPP_DOMAIN` = `meet.jitsi` ;
- `ENABLE_GUESTS` : `1` (l'invite rejoint par le lien) ;
- `XMPP_MUC_MODULES` : ajouter `token_affiliation` pour que le jeton distingue
  moderateur et participant, sans plugin qui redonne l'animation a tous.

Le secret doit etre ecrit dans l'etat prive de la pile (proprietaire root, 0600),
pas dans le depot, et le fichier de configuration doit rester hors du repertoire
servi.

## Verification, deux navigateurs

1. Ouvrir l'intranet avec un compte habilite, lancer une reunion : le createur
   arrive moderateur (il voit les controles de moderation, il peut expulser et
   couper les micros).
2. Ouvrir le meme lien dans un navigateur sans session Alegria : l'invite arrive
   participant, sans controle de moderation, et passe par le salon d'attente si
   le lobby est actif.
3. Verifier qu'une salle ouverte sans jeton ne donne pas de moderateur.
4. Verifier que le jeton n'apparait ni dans les journaux de Caddy ni dans ceux de
   la pile, et que la page du lanceur est en `Referrer-Policy: no-referrer`.

## Retour arriere

Remettre `AUTH_TYPE=internal` et `JWT_ALLOW_EMPTY=1` dans les reglages de la pile,
rejouer `pilot.py apply`, et remettre `ALEGRIA_JITSI_SSO_ENABLED=false` dans le
runtime.env. Les comptes organisateurs existants restent valables : la bascule ne
les supprime pas.
