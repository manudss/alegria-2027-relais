# Bascule de la boite de test Mailpit vers ce role

Etat au 1er janvier : la pile du role tourne a cote de l'ancienne. La passerelle
protege l'UI du role sur `mailpit.alegria2027.fr` (UI 18185, SMTP de bord 11025,
passerelle 19443). L'ancienne pile `/opt/alegria-mailpit` sert encore l'UI sur
18085 et **tout le SMTP public** (465/2465/2525, 1465, bord 1026).

## Ce que le role porte maintenant

La surface publique est ecrite dans le role et desactivee par defaut. Avec
`tools_mailpit_public_smtp=true`, le role sert exactement ce que servait
l'ancienne pile :

- **Soumission publique** sur `capture` : ecoute `0.0.0.0:1025`, publie
  `0.0.0.0:465`, `0.0.0.0:2465`, `0.0.0.0:2525` et `127.0.0.1:1465`, avec TLS
  (`MP_SMTP_TLS_CERT`/`MP_SMTP_TLS_KEY` sur le repertoire
  `tools_mailpit_tls_dir`, par defaut `/var/lib/alegria-mailpit/tls`), fichier
  d'authentification `tools_mailpit_smtp_auth_file` et `MP_SMTP_REQUIRE_TLS`.
- **Bord d'entree `mx`** : ecoute `0.0.0.0:1025`, publie
  `127.0.0.1:{{ tools_mailpit_edge_port }}` (11025 en rodage, 1026 apres la
  bascule), TLS, et relais vers la capture.
- **Relais du bord** : le fichier `edge-handoff.yaml` est desormais rendu par le
  role. En rodage il vise `capture:1025` en clair ; en public il vise l'alias
  `mailpit.alegria2027.fr:1025` sous TLS avec authentification
  (`tools_mailpit_edge_relay_user`, mot de passe par
  `tools_mailpit_edge_relay_password`, jamais dans le depot).
- **Reseau de poignee de main** : en public, la capture rejoint le reseau
  interne `alegria-mailpit_handoff` sous l'alias `mailpit.alegria2027.fr`, et le
  bord le rejoint aussi. Le role cree le reseau s'il manque.
- **Donnees** : `/var/lib/alegria-tools/mailpit/data/capture.sqlite` et
  `edge/edge.sqlite`.

Le role refuse de demarrer la surface publique si le certificat, la cle, le
fichier d'authentification ou le mot de passe du relais manquent, et il verifie
ensuite que les quatre ports publics ecoutent.

## Etapes

1. **Repeter sur les ports de rodage** (etat actuel) : envoyer un message depuis
   un client SMTP vers une adresse `@test.alegria2027.fr` et verifier qu'il
   arrive dans la capture du role ; verifier aussi un message entrant par le
   bord. Rien n'est servi au public pendant cette etape.
2. **Basculer** : arreter l'ancienne pile, puis rejouer le role avec
   `-e tools_mailpit_write_confirmed=true -e tools_mailpit_public_smtp=true
   -e tools_mailpit_ui_port=18085 -e tools_mailpit_edge_port=1026
   -e tools_mailpit_edge_relay_password=...`, recharger Caddy pour que l'UI du
   role soit servie, puis verifier l'acces SSO et la capture d'un message reel.
3. **Donnees** : la capture du role demarre vide. Si l'historique des messages
   de test doit suivre, copier `capture.sqlite` a l'arret de l'ancienne pile.
4. **Retour arriere** : relancer `/opt/alegria-mailpit` et remettre la route
   Caddy precedente. L'ancienne pile n'est pas modifiee par la bascule.

## Points de vigilance

- Les ports publics ne peuvent pas etre tenus par deux piles : arreter
  l'ancienne avant de rejouer le role avec les ports servis.
- Les fichiers TLS et le fichier d'authentification SMTP sont ceux de l'ancienne
  pile, montes en lecture seule. Ils doivent survivre a son arret : ne pas
  supprimer `/var/lib/alegria-mailpit` avant d'avoir verifie la surface.
- Caddy doit avoir `MAILPIT_BROWSER_UPSTREAM_AUTHORIZATION` dans son
  environnement : l'UI du role est protegee par un mot de passe en amont.
- La passerelle ne protege que l'UI ; le SMTP ne passe jamais par elle.
- Verifier apres la bascule que le bord relaie toujours vers la capture, et que
  la capture affiche bien le message recu.
