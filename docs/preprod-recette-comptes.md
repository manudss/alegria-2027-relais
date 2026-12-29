# Préprod de recette : gestion des comptes active

Depuis le 29 décembre 2026, la préprod servie (`deploy/preproduction/served_candidate.compose.yml`) ne porte plus `NEON_AUTH_DURABLE_CANARY` ni `NEON_AUTH_OVH_DEMO_SIGN_IN`. La gestion des comptes y est donc active : réinitialisation de mot de passe, lien magique et connexion Google sont testables.

## Ce que ces deux variables faisaient

`isDurableAuthCanary()` (`apps/api/src/app/core/auth/ovh-durable-auth.ts`) considère la recette en mode canari dès que l'une de ces variables est définie, et non seulement quand elle vaut `true`. En mode canari :

- `assertIdentityWritesEnabled()` lève `503 La gestion des comptes est désactivée pendant la recette.` sur toute écriture d'identité : demande de lien magique, réinitialisation de mot de passe, inscription de test ;
- `typeorm.config.ts` refuse de démarrer si la cible durable (`OVH_AUTH_TARGET_*` + `DATABASE_URL`) ne correspond pas exactement ;
- `durableDemoSignInTarget()` autorise la connexion de démonstration `seeded-preprod-v1` et assouplit le contrôle d'origine (`isDurableDemoOrigin`) ;
- le garde de session limite les comptes de recette aux routes `/api/users/me` et `/api/home`.

## Ce que le retrait change

- Les écritures d'identité passent : le formulaire de nouveau mot de passe aboutit, le lien magique peut être demandé et consommé, la connexion Google devient testable.
- La connexion de démonstration `seeded-preprod-v1` disparaît. Les comptes de recette se connectent par le chemin Neon normal, avec leur adresse et leur mot de passe réels.
- Les comptes de recette ne sont plus bridés aux routes profil et accueil.
- Le contrôle applicatif de la cible de base ne s'exécute plus au démarrage. `DATABASE_URL` pointe toujours sur la branche Neon de préprod, et `ALEGRIA_PREPROD_STRICT_DB=true` reste en place.
- Le mode capture du courrier reste actif (`NEON_AUTH_EMAIL_LINKS_MODE=capture`) : le service ne retient que les adresses `@test.alegria2027.fr` et tout part vers Mailpit, jamais vers un destinataire réel.

## Retour arrière

Remettre les deux variables dans le compose :

```yaml
      NEON_AUTH_DURABLE_CANARY: 'true'
      NEON_AUTH_OVH_DEMO_SIGN_IN: seeded-preprod-v1
```

puis relancer la chaîne de candidat (`preprod-served-candidate.yml`, `-candidate-start.yml`, `-switch.yml`, `-stop.yml`). Le retour remet la garde 503, la connexion de démonstration et le bridage des comptes de recette.
