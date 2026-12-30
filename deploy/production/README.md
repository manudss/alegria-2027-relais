# Alegria sur le VPS : mise en production

Cette installation (compose unique, `deploy.sh`, `install.sh`, clé SSH de déploiement propre) est **retirée**. Elle a servi la première mise en production le 26 décembre ; la production est passée depuis sur le cycle de livraison à deux slots, et ses fichiers ont été supprimés du serveur le 30 décembre 2026.

Le chemin en service est décrit dans [`release-cycle/README.md`](release-cycle/README.md) :

1. un push sur `prod` construit et publie la paire d'images par digest (`vps-production.yml`) ;
2. le formulaire « Alegria : operer la production » exécute `prepare`, `validate`, `activate` (ou `deploy`, qui enchaîne les trois) depuis la branche `prod` ;
3. `rollback` ramène le slot précédent, sans republier.

Ce qui reste dans ce dossier appartient au cycle en service : `release-cycle/` (broker, envoi des requêtes, vérifications), `smoke.sh`, `check-database.cjs` et `runtime/` (installés sur l'hôte par `install-broker.sh`).

Ne pas recréer de compose unique ni de clé de déploiement séparée : le compte à commande forcée et le broker sont ce qui garantit la publication exacte du SHA en tête de `prod`.
