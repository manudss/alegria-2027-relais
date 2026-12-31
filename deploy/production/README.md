# Alegria sur le VPS : mise en production

Cette installation (compose unique, `deploy.sh`, `install.sh`, clé SSH de déploiement propre) est **retirée**. Elle a servi la première mise en production le 26 décembre ; la production est passée depuis sur le cycle de livraison à deux slots, et ses fichiers ont été supprimés du serveur le 30 décembre 2026.

Le chemin en service est décrit dans [`release-cycle/README.md`](release-cycle/README.md) :

1. un push sur `prod` construit et publie la paire d'images par digest (`vps-production.yml`) ;
2. le formulaire « Alegria : operer la production » déploie depuis la branche `prod` en jouant les playbooks Ansible de `deploy/ansible/` sur l'hôte (`deploy` = cycle complet, `status` = lecture seule) ;
3. `rollback` rebascule les routes sur le slot précédent, sans republier.

Ce qui reste dans ce dossier appartient à la publication : `release-cycle/` (`publish.sh`, `find-prior.sh`, `migration-inventory.cjs`), `smoke.sh`, `check-database.cjs` et `runtime/`.

Ne pas recréer de compose unique ni de clé de déploiement séparée. Le déploiement n'a plus qu'une entrée, le formulaire, et le broker qui vivait ici a été retiré le 31 décembre 2026.
