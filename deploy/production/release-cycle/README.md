# Cycle de mise en production : ce qui reste ici

La production se déploie par un seul chemin, le formulaire **« Alegria : operer la production »** (`.github/workflows/vps-production-operations.yml`, dispatché sur `prod`). Il appelle les playbooks Ansible de `deploy/ansible/` (`prod-release.yml` et ses étapes) sur l'hôte, avec les images publiées par `vps-production.yml`.

Le broker Python, le compte SSH à commande forcée, les scripts d'envoi et de vérification de requête, leurs tests et le harnais `scripts/check-prod-operations-harness.test.mjs` ont été retirés le 31 décembre 2026 : ils doublaient ce chemin, et deux routes pour un même geste finissent toujours par diverger. Le formulaire garde son nom, son fichier et son emplacement ; il a maintenant trois opérations (`status`, `deploy`, `rollback`) et une branche en liste fermée (`prod`, `main`).

Ce qui reste dans ce dossier sert la publication, pas le déploiement :

- `publish.sh` : construit et publie les deux images par digest, puis écrit `release.json` ;
- `find-prior.sh` : retrouve la release précédente, pour la comparaison de la recette ;
- `migration-inventory.cjs` : inventaire des migrations, monté dans l'image de migration.

Le retour arrière n'a été joué qu'à blanc : `rollback` rebascule les routes sur le slot précédent et l'enregistre comme actif, mais aucun retour arrière réel n'a encore eu lieu en production. Le premier vrai test reste à faire, et c'est écrit aussi sur la page Notion du processus.
