# Deux référentiels distincts : rôles et types d'équipes

L'application porte deux listes qui se ressemblent par leur forme (un code stable et un libellé) et qu'il ne faut pas confondre.

## `roles` — les droits applicatifs

Un code de rôle ouvre des écrans et des actions : `ADMIN`, `SCANNER`, `ANIMATOR`, `VIEWER`… Il est attribué par la table `user_roles` et lu par le contrôle d'accès. C'est le seul des deux qui donne des droits.

## `volunteer_team_types` — les fonctions de terrain

Un type d'équipe décrit ce que fait une équipe sur le terrain : Accueil, Sécurité, Restauration, Animation et programme, Logistique et transports, Santé et secours, Hébergement et familles, Scanners, Coordination. Il sert au classement et au filtre des équipes. Il ne donne aucun droit, et aucune équipe n'est déduite d'un rôle.

## Pourquoi les garder séparés

Les deux listes évoluent pour des raisons différentes : un rôle change quand les droits changent, un type d'équipe quand l'organisation du terrain change. Les fusionner ferait dépendre l'un de l'autre, et donnerait l'illusion qu'ajouter un type d'équipe accorde un accès.

Les données de référence des deux vivent dans des migrations distinctes, toutes deux idempotentes : `BaseRoles` et `ReferenceCommissions`.

## Décision ouverte

Faut-il un jour aligner les codes des deux listes, ou les fusionner ? La question est posée à Emmanuel et n'est pas tranchée. Tant qu'elle ne l'est pas, aucun code ne lit l'une des listes pour l'autre, et aucune migration ne synchronise l'une vers l'autre.
