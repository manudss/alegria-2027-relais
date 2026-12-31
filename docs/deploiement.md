# Historique : ancien déploiement GitHub Actions vers Render

> Les workflows historiques de publication et de migration Render sont retirés dans le lot de transition OVH. Ne pas suivre les étapes ci-dessous pour déployer. Cet historique ne change pas les services existants. Les previews Render des PR ont leur propre workflow. Voir `deploy/ovh/README.md` pour les limites de la recette OVH.

`main` reste deploye automatiquement. Les builds sont faits sur GitHub Actions,
les trois fronts sont copies sur les CDN Render du premier compte. La copie
consomme peu de minutes, mais pas zero : environ 1 minute observee pour les trois
premiers deploys le 21 novembre 2026. Rester dans les quotas Hobby gratuits,
sans carte ni changement de plan.

## Cibles actuelles

| Surface | URL | Compte Render | Dossier sur deploy |
| --- | --- | --- | --- |
| Site public | https://allegria-2027.onrender.com/ | premier compte | site |
| Intranet | https://intranet-allegria-2027-1.onrender.com/ | premier compte | web |
| Mobile Jour J | https://allegria-mobile.onrender.com/ | premier compte | mobile |
| API | https://alegria.dss.name/ | premier compte | image GHCR |
| Espace famille | https://alegria.dss.name/familles/espace-famille | premier compte, API | inclus dans l'image |

Depuis le 3 dec. 2026, tous les deploiements Alegria sont sur le premier compte Render. Le second compte est reserve a Lyam (previews) et a `iam-demo-apps`. Les anciens sites `alegria-live-*` du second compte sont supprimes.
Aucun deplacement de donnees, de domaine ou de DNS.

## Chaine automatique

1. `Prod image (GHCR)` construit et publie l'image API sur un push sur `main`.
2. `Prod deploy (Render)` conserve ses jobs existants de migrations Neon et
   de deploy API. Cette maintenance ne les modifie pas.
3. Le job statique extrait la revision du run image declencheur (ou celle du
   lancement manuel), construit web/site/mobile et publie les dist sur `deploy`.
4. Les trois services statiques suivent `deploy`, auto-deploy au commit.
   Pas d'appel aux anciens services Render, ni de nouvelle cle API a installer.
5. `check-static-production.mjs` attend au maximum dix minutes : pour chaque
   CDN, le marqueur `deployment.json` doit donner la revision source attendue,
   l'empreinte SHA-256 de l'index doit correspondre, les assets principaux
   doivent etre accessibles et `app-config.json` doit viser l'API existante.
   Les erreurs reseau, une ancienne revision et un fallback HTML ne valent
   pas une livraison reussie. Les lectures sont espacees de quinze secondes.
6. Le job de sante controle l'API, les trois nouvelles URLs et l'espace famille.

Le marqueur expose seulement le nom de l'application, le SHA source et
l'empreinte de l'index. Aucune donnee privee ni aucun secret.

## Configuration Render deja en place

Pour les trois nouveaux services : branche `deploy`, build vide,
`SKIP_INSTALL_DEPS=true`, dossier publie `site`, `web` ou `mobile`,
auto-deploy au commit, rewrite SPA `/*` vers `/index.html`.

Sur le site public, la regle `/api/*` vers
`https://alegria.dss.name/api/*` doit rester avant le fallback SPA : les
formulaires publics utilisent des appels relatifs. L'espace famille redirige
vers l'origine de l'API, pour conserver les cookies sur cette origine.

`CORS_ORIGIN` de l'API inclut les trois nouvelles origines exactes, en plus
des origines historiques. Ne jamais remplacer l'ensemble des variables
d'environnement pour changer une seule valeur.

Les checks attendent l'auto-deploy. Si le webhook Render ne se declenche pas,
le workflow echoue explicitement au lieu de presenter une ancienne version
comme actuelle. Inspecter le service concerne et, si necessaire, lancer son
redeploiement du commit de `deploy` depuis Render, sans lancer un build source.

## Secrets conserves

- `RENDER_API_KEY` reste la cle du premier compte pour le job API uniquement.
- `ALLEGRIA_PROD_DATABASE_URL` reste la connexion de production existante.
- `ALLEGRIA_PROD_DATABASE_URL_DIRECT` reste optionnel pour les migrations.


## Retour arriere et limites

- Preferer `git revert` sur une branche, puis PR et fusion par le proprietaire :
  la chaine republie les dist et leurs marqueurs coherents.
- Un rollback manuel dans Render vers un ancien commit reste possible. Un ancien
  commit sans `deployment.json` ne satisfait volontairement pas le nouveau check.
- L'API garde son mecanisme existant de rollback d'image. Les migrations n'ont
  pas de rollback automatique.
- `render-static-deploy.mjs` reste disponible comme ancien outil manuel, mais
  n'est plus appele par le workflow de production.
- `render.yaml` est un ancien blueprint de demo, inerte et laisse en place.
- Les tests de cette maintenance sont locaux et CI, sans creation de service
  preview, sans execution de migration/deploy prod depuis la branche de PR.
  Le premier controle bout en bout du nouveau workflow attend sa fusion.

## Retour arriere en production (OVH, deux slots)

La production OVH ne sert qu'un slot a la fois : `a` sur `127.0.0.1:18090`,
`b` sur `127.0.0.1:18091`. Le deploiement remplit le slot libre, le verifie en
boucle locale, puis bascule les routes Caddy. L'ancien slot reste demarre avec
son image : c'est la cible de retour arriere.

`/opt/alegria-production-neon/release-cycle/state.json` (root, `0600`) porte
`active`, `previous` et, pour chaque slot, le sha, le numero de version, les
digests runtime et migration et les runs de publication et de CI. C'est la
source de verite de ce que sert chaque slot ; `.release-current` n'est qu'un
recu d'amorcage.

Le nettoyage garde exactement deux images runtime, celle du slot servi et celle
du slot precedent. Un retour arriere ne reconstruit donc rien et ne rejoue
aucune migration.

1. Lire `state.json` et confirmer que `previous` est le slot a remettre en
   service, avec le sha attendu.
2. Basculer les routes vers ce slot : `prod-slot-switch.yml` avec
   `alegria_prod_slot=<previous>` et son port (`18090` pour `a`, `18091` pour
   `b`). Le playbook refuse un conteneur non sain, une image qui ne correspond
   pas au compose du slot, et revient de lui-meme aux routes precedentes si un
   hote ne repond pas.
3. Enregistrer l'etat : `prod-slot-record.yml` avec le meme slot, pour que
   `active` et `previous` disent la verite au passage suivant.
4. Verifier `/api/version` (numero, sha, slot), les trois hotes, et
   `/opt/alegria-production-neon/state/neon-activity.jsonl` qui doit continuer
   de grossir.

Les migrations n'ont pas de retour arriere automatique : un retour arriere
n'est sur qu'entre deux releases dont le schema reste compatible, ce qui est le
cas tant que les migrations sont additives.
