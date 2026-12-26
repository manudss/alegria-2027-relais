# Alegria : cycle de mise en production sur le nouveau VPS

`prod` construit et **publie** ; elle ne déploie pas automatiquement. Après la CI réussie du SHA exact, le workflow `vps-production.yml` teste deux images sur PostgreSQL jetable, contrôle l'inventaire du runtime et publie deux références GHCR par digest (runtime et migrateur). On utilise le fichier `release.json` du run réussi, pas un tag mobile. Le workflow `preproduction-deploy.yml` exécuté **sur `prod`** pilote cinq opérations distinctes. Ce nom de fichier est aussi présent sur `main`, condition de GitHub pour `workflow_dispatch`. Sa version sur `main`, son workflow Render et leurs secrets ne changent pas. Ne jamais oublier `--ref prod`.

Seuls les ports loopback `18090` et `18091` du projet Neon dédié sont concernés. Les environnements de test, l'ancien slot, Render, l'apex, les trois outils annexes et leurs règles d'accès restent séparés. Ce guide ne transfère aucune donnée et n'initialise aucun compte. La base doit être amorcée par la procédure privée d'installation Neon déjà vérifiée sur le terrain.

## Installation par l'opérateur VPS, une fois

1. Garder les contrôles `verify` et `API auth smoke test (fictitious data)` obligatoires sur `prod` et la règle de branche `prod` seule sur l'environnement `alegria-vps-production`. Lors de la première livraison, vérifier que le merge ne passe jamais par une révision intermédiaire ayant encore l'ancien job de déploiement. Les nouvelles références suivent par PR, pas par push direct.
2. Attester le premier slot `127.0.0.1:18090`, le reçu `.release-current`, les rôles et trois fichiers root `0600` (`identity.env`, `runtime.env`, `migration.env`), la santé, l'absence de données de démo, les origines Better Auth et la désactivation de Swagger. Vérifier une fois `18091` libre et la capacité mémoire/disque des deux images en parallèle. Vérifier la visibilité du registre public à partir du VPS ; le broker ne se sert d'aucun jeton de registre existant. L'import Caddy ne doit jamais remplacer une configuration étrangère.
3. Depuis la révision approuvée, lancer en root `bash deploy/production/release-cycle/install-broker.sh /chemin/cle-publique-dediee.pub`. Le compte `alegria-release` n'a qu'une clé publique dont la commande SSH est imposée et un `sudo` exact, sans arguments. Déposer la nouvelle clé privée uniquement dans GitHub Environments, sous `ALEGRIA_RELEASE_CYCLE_SSH_KEY`. Renseigner `ALEGRIA_RELEASE_CYCLE_SSH_HOST` et la seule ligne Ed25519 de `known_hosts` vérifiée hors bande dans `ALEGRIA_RELEASE_CYCLE_SSH_KNOWN_HOSTS`. Ne jamais reprendre les anciens secrets ni mettre une chaîne DB dans GitHub.
4. Préparer le Caddyfile avec l'unique import **au niveau racine** `import /etc/caddy/alegria-production-neon.caddy`. Si les trois adresses prod ne sont pas encore servies, produire le fragment sans route avec `sudo /usr/local/sbin/alegria-production-release --render-dark`, l'installer atomiquement à cet emplacement (root `0644`), puis vérifier `caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile` et recharger Caddy. S'assurer que les trois `test-*`, Nextcloud, Jitsi et Mailpit gardent exactement leurs routes ; l'ajout d'un import vide ne publie pas l'application. Exécuter ensuite `sudo /usr/local/sbin/alegria-production-release --initialize-dark`. Pour reprendre une installation déjà active sur `18090` seulement après avoir prouvé les routes et TLS, l'équivalent est `--render-active-a` puis `--initialize-active-a`. Le fragment doit être identique octet par octet. Ne pas écraser les autres hôtes pour l'obtenir.
5. Lancer `status` depuis GitHub. La vérification doit afficher `active_sha` (`none` si le proxy est fermé) ainsi que le reçu du premier slot. Un échec SSH est un blocage d'installation à corriger ; ne jamais basculer vers le compte historique. Un échec sur un ancien reçu ou l'absence de `/api/docs-json` fermé exige de terminer le bootstrap sur une image durcie.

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
