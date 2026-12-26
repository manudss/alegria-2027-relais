# Alegria : cycle de mise en production sur le nouveau VPS

`prod` construit et **publie** ; elle ne déploie pas automatiquement. Après la CI réussie du SHA exact, le workflow `vps-production.yml` teste deux images sur PostgreSQL jetable, contrôle l'inventaire du runtime et publie deux références GHCR par digest (runtime et migrateur). On utilise le fichier `release.json` du run réussi, pas un tag mobile. Le workflow `preproduction-deploy.yml` exécuté **sur `prod`** pilote cinq opérations distinctes. Ce nom de fichier est aussi présent sur `main`, condition de GitHub pour `workflow_dispatch`. Sa version sur `main`, son workflow Render et leurs secrets ne changent pas. Ne jamais oublier `--ref prod`.

Seuls les ports loopback `18090` et `18091` du projet Neon dédié sont concernés. Les environnements de test, l'ancien slot, Render, l'apex, les trois outils annexes et leurs règles d'accès restent séparés. Ce guide ne transfère aucune donnée et n'initialise aucun compte.

**Reçus de la première installation (27 décembre 2026).** Le [slot privé](https://github.com/manudss/intranet-allegria-2027/actions/runs/52021841768) a démarré sur la nouvelle base. La [recette Better Auth](https://github.com/manudss/intranet-allegria-2027/actions/runs/52023356521) a confirmé connexion, rôle ADMIN, cookie strict et fermeture de session pour les origines intranet et mobile sur le port privé. Le [bootstrap du broker](https://github.com/manudss/intranet-allegria-2027/actions/runs/52024578757) a ensuite attesté `active_sha=none` sans ajouter de route, avant la [fusion #119](https://github.com/manudss/intranet-allegria-2027/pull/119) dans `prod`. Ces reçus n'attestent ni une activation HTTPS, ni un retour arrière entre deux versions, ni la migration de données Render. La [première tentative de publication](https://github.com/manudss/intranet-allegria-2027/actions/runs/52024999982) a échoué avant la base jetable sur la lecture de l'historique sans reçu de release ; le [correctif #121](https://github.com/manudss/intranet-allegria-2027/pull/121) teste aussi ce cas.

## Première installation : parcours GitHub Actions réservé au pilote

1. Garder les contrôles `verify` et `API auth smoke test (fictitious data)` obligatoires sur `prod` et la règle de branche `prod` seule sur l'environnement `alegria-vps-production`. Lors de la première livraison, vérifier que le merge ne passe jamais par une révision intermédiaire ayant encore l'ancien job de déploiement. Les nouvelles références suivent par PR, pas par push direct.
2. Terminer et attester l'amorçage privé, distinct du cycle de livraison. Il faut un reçu `.release-current` avec l'image durcie réellement lancée sur `127.0.0.1:18090`, les rôles et trois fichiers root `0600` (`identity.env`, `runtime.env`, `migration.env`), la santé, l'absence de données de démo, les origines Better Auth et la fermeture de Swagger. Reconfirmer `18091` libre, la mémoire et le disque pour les deux images et la lecture du registre public depuis le VPS. Arrêter si une tentative antérieure a laissé un état partiel : ni réinitialisation, ni relance à l'aveugle.
3. L'amorçage du broker utilise `alegria-ovh-new-production-broker.yml` sur la branche opérateur, dans `alegria-ovh-preprod-isolated`. Il exige un reçu qui lie une tête de PR exacte vers `prod`, les deux runs **PR** réussis (`ci.yml`, `vps-production.yml`) et l'empreinte de la clé publique dédiée. C'est un job d'installation initiale, pas un job à relancer sur un broker déjà présent. En cas de nouvel hôte, réviser les références et leurs reçus, vérifier les ports, l'état Caddy et l'absence de compte/fragment/journal partiels avant d'armer le job. Le verrou Caddy existant reste le même fichier ; le wrapper atteste le propriétaire et la prise du verrou avant de ramener au besoin son mode à `0600`.
4. Le job installe la commande SSH limitée et le fragment Caddy vide, vérifie que l'adaptation Caddy ne change aucune route, puis initialise le broker encore fermé. Attendre son reçu : `Dedicated broker installed. Caddy route tree unchanged. First slot ready; active_sha=none.` Conserver les trois `test-*`, Nextcloud, Jitsi et Mailpit inchangés. Ce reçu n'est ni une publication, ni une activation. Le pilote vérifie ensuite les secrets `ALEGRIA_RELEASE_CYCLE_SSH_KEY`, `ALEGRIA_RELEASE_CYCLE_SSH_HOST` et `ALEGRIA_RELEASE_CYCLE_SSH_KNOWN_HOSTS` dans l'environnement de livraison `alegria-vps-production`. Ne réutiliser aucun secret historique et ne déposer aucune chaîne DB dans GitHub.
5. Quand la chaîne est disponible sur `prod`, lancer `status` depuis GitHub. Le résultat doit afficher `active_sha=none` si les routes restent fermées, ainsi que le reçu du premier slot. Un échec SSH ou un premier slot non attesté bloque le parcours ; ne pas substituer le compte historique.

### Contrat interne du broker, pas un parcours manuel

Le job appelle sous privilèges `install-broker.sh` avec **la clé publique** ; le compte `alegria-release` n'a qu'une commande forcée et un `sudo` limité à cette commande sans arguments. Le wrapper fabrique le fragment vide avec `--render-dark`, vérifie l'unique import Caddy de niveau racine `import /etc/caddy/alegria-production-neon.caddy`, compare la configuration avant/après et appelle `--initialize-dark`. Les variantes `--render-active-a` et `--initialize-active-a` ne sont qu'un contrat de reprise d'un slot existant ; elles ne constituent pas un parcours testé ni un moyen de contourner le job. Ces appels sont documentés pour diagnostiquer le code ; aucune étape normale de l'opérateur n'invite à les lancer manuellement.

## Procédure pour chaque version

Ouvrir une PR vers `prod`, attendre les contrôles et fusionner selon les permissions du dépôt. Le nouveau SHA doit avoir sa propre CI `push` verte. Attendre le run `vps-production.yml` de ce même SHA, télécharger `alegria-prod-release-<sha>`, vérifier `release.json`, les deux digests, l'inventaire et, si présent, `migration-evidence.json`. Une publication incomplète n'est pas une livraison.

```bash
repo=manudss/intranet-allegria-2027
workflow=preproduction-deploy.yml
# L'ID de publication et le SHA actif sont repris dans les reçus, jamais devinés.
gh workflow run "$workflow" -R "$repo" --ref prod -f operation=status
gh workflow run "$workflow" -R "$repo" --ref prod -f operation=prepare \
  -f publication_run="$publication_run" -f expected_active="$active_sha" -f confirm=prepare
gh workflow run "$workflow" -R "$repo" --ref prod -f operation=validate \
  -f publication_run="$publication_run" -f expected_active="$active_sha" -f confirm=validate
gh workflow run "$workflow" -R "$repo" --ref prod -f operation=activate \
  -f publication_run="$publication_run" -f expected_active="$active_sha" -f confirm=activate
```

Attendre et contrôler le résultat de chaque run (`gh run watch ID -R "$repo" --exit-status`). `prepare` installe la paire exacte en privé (versions distinctes, même branche Neon, aucune seed). Il n'active aucune route. `validate` répète les contrôles et atteste le digest du conteneur, la santé de la base, les trois fronts et leurs bundles, l'accès privé fermé, les origines cookies et Swagger fermé. Il ne remplace pas la recette fonctionnelle avec comptes de test approuvés : connexion, session, déconnexion, droits, intranet, site, Jour J mobile/PWA et test mail/famille si activé. Ne pas déduire un vrai login d'un 204 anonyme. Les outils SSO et le compte administrateur ont chacun leurs preuves séparées.

`activate` exige le reçu du passage distinct de `validate`, le SHA actif attendu et un Caddy dont l'adaptation laisse intacts les autres services. Le broker bascule les trois hôtes en un rechargement, contrôle TLS via les vhosts du VPS et restaure la configuration précédente si la sonde locale échoue. GitHub contrôle ensuite via DNS/TLS depuis le runner. En cas d'échec de cette dernière sonde, utiliser `status` immédiatement : le changement de proxy peut avoir été commis, et peut alors nécessiter une action de rollback. Après un succès, conserver les reçus, le SHA actif, le précédent, les essais réellement faits et la date de fin de la fenêtre de retour.

### Lorsque le schéma change

Le mode par défaut `no-pending` ne lance aucun DDL si des migrations sont en attente. Les nouvelles migrations doivent être compatibles avec l'application encore en service, et avec sa remise en route après DDL. Pour un changement additif seulement, le run de publication doit fournir le reçu `migration-evidence.json` dont le `previous_sha` correspond **au SHA actif**, prouvant l'image précédente avant, après et après redémarrage sur la base jetable migrée, ainsi que la conservation d'une ligne sentinelle. Le pilote doit aussi relire les migrations et vérifier la sauvegarde/PITR et le plan de reprise sur une branche Neon isolée, avant de demander au job `prepare` `-f migration_policy=expand-only -f migration_evidence="https://github.com/$repo/actions/runs/$publication_run"`. Si la preuve manque (première publication, ancien SHA actif après un rollback, artefact expiré, test en échec), ne pas lancer les migrations avec cette procédure. Ne pas autoriser de migration destructive via ce mode. Le code n'atteste pas à lui seul l'intégrité du contenu métier ni la restauration de données réelles.

### Revenir à l'application précédente

```bash
gh workflow run "$workflow" -R "$repo" --ref prod -f operation=status
gh workflow run "$workflow" -R "$repo" --ref prod -f operation=rollback \
  -f expected_active="$active_sha" -f rollback_to="$previous_sha" -f confirm=rollback
```

Le broker vérifie que le précédent correspond au SHA indiqué et fonctionne **sur le schéma courant**, puis rebascule seulement le proxy. Il ne restaure, ne modifie et ne rétrograde jamais Neon. En première ouverture depuis un proxy fermé, le secours autorisé est `rollback_to=none`, qui retire seulement les trois routes, sans rediriger vers Render ni vers le slot historique. Pour éprouver le vrai rollback applicatif, il faut deux versions distinctes et déjà validées dans les deux slots, constater le SHA servi après la bascule et vérifier les données avant/après avec des lectures approuvées. Un retrait de la première ouverture, ni un essai local, ne prouve ce retour à une version applicative précédente sur le VPS.

Il y a deux slots. Tant que le précédent sert de retour arrière, `prepare` refuse de l'écraser. Après la fenêtre de retour décidée, `confirm=prepare-replaces-rollback` autorise son remplacement, sans toucher l'actif. Durant cette préparation il n'y a plus de deuxième version prête pour l'actif actuel ; conserver les digests et choisir le créneau en conséquence. Le nouveau cycle recrée une paire active/précédente dès l'activation suivante. Un état interrompu (`prepare-in-progress.json` ou `edge-in-progress.json`) bloque les actions : ne pas supprimer le journal à l'aveugle. Réconcilier en lecture les digests/labels, le conteneur actif, le Caddyfile, les ports, les migrations et la santé du produit. Aucune commande `migration:revert`, `db:migrate`, seed, suppression historique ou restauration sur une base ouverte aux écritures. Les captures de reprise et fichiers d'identité restent privés ; ne jamais les joindre aux logs d'un run public.

## Vérification hors production

`CADDY_BIN=/chemin/caddy PYTHONDONTWRITEBYTECODE=1 python3 deploy/production/release-cycle/test_broker.py` lance les essais d'état et, si Caddy est présent, la vérification de trois vhosts sur deux origines loopback avec vrai rechargement Caddy. `actionlint .github/workflows/vps-production.yml .github/workflows/preproduction-deploy.yml` contrôle les deux workflows. Les runs de PR testent aussi les vraies images et la base jetable, sans publier ni contacter l'hôte. Aucun essai isolé n'est un reçu d'exécution VPS, GitHub ou Neon réel.
