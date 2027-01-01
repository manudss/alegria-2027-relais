#!/usr/bin/env bash
# Run only against the isolated PostgreSQL container created below. No external credentials.
set -euo pipefail
runtime=${1:?runtime image required}
migration=${2:?migration image required}
[[ "$runtime" == alegria-vps-candidate:* && "$migration" == alegria-vps-candidate:migrate-* ]]
project=alegria-vps-check-$$
net=$project-net
pg=$project-db
api=$project-api
cleanup() {
  docker rm -fv "$api" "$pg" "$project-previous" || true
  docker network rm "$net" || true
}
trap cleanup EXIT
# The disposable database never has a published host port.
docker network create "$net"
docker run -d --name "$pg" --network "$net" --memory 512m --cpus 1 \
  -e POSTGRES_USER=candidate -e POSTGRES_PASSWORD=candidate-only -e POSTGRES_DB=candidate postgres:17-alpine
for _ in $(seq 1 30); do
  if docker exec "$pg" pg_isready -h 127.0.0.1 -U candidate -d candidate; then break; fi
  sleep 1
done
docker exec "$pg" pg_isready -h 127.0.0.1 -U candidate -d candidate
url="postgresql://candidate:candidate-only@$pg:5432/candidate"
migrate() {
  local image=${1:-$migration}
  docker run --rm --network "$net" --user node --cap-drop ALL --security-opt no-new-privileges \
    --memory 1g --cpus 1.5 -e NODE_ENV=production -e DB_SSL=false -e DATABASE_URL="$url" \
    "$image" npm run migration:run
}
sql() { docker exec "$pg" psql -X -qAt -v ON_ERROR_STOP=1 -U candidate -d candidate -c "$1"; }
inventory() {
  docker run --rm --network "$net" --user node --cap-drop ALL --security-opt no-new-privileges \
    --memory 1g --cpus 1.5 -e NODE_ENV=production -e DB_SSL=false -e DATABASE_URL="$url" \
    "$migration" node /app/deploy/production/release-cycle/migration-inventory.cjs
}
launch() {
  local name=$1 image=$2
  docker run -d --name "$name" --network "$net" --user node --cap-drop ALL --security-opt no-new-privileges \
    --memory 1g --cpus 1.5 -e NODE_ENV=production -e DB_SSL=false -e DATABASE_URL="$url" \
    -e CORS_ORIGIN=http://127.0.0.1:18084 -e PREVIEW_DEPLOYMENT=false -e FAMILY_MAIL_PROVIDER=disabled -e ALEGRIA_DISABLE_SWAGGER=true \
    -e PREPROD_DISABLE_EXTERNAL_MAP_SERVICES=true -p 127.0.0.1::3000 "$image" >&2
  loopback_port "$name"
}
loopback_port() {
  local address
  address=$(docker port "$1" 3000/tcp) || return
  [[ "$address" =~ ^127[.]0[.]0[.]1:[0-9]{1,5}$ ]] || { echo "Expected one loopback port binding" >&2; return 1; }
  printf "%s\n" "$address"
}
smoke() {
  local base=$1
  for _ in $(seq 1 45); do
    if curl -fSs "$base/health"; then break; fi
    sleep 2
  done
  bash "$(dirname "$0")/smoke.sh" "$base"
}
empty() {
  local count=${1:-0}
  [[ $(sql 'SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM participants), (SELECT count(*) FROM document_links)') == "0|$count|0" ]]
}
participant_count=0
verify_fixture() {
  [[ $(sql 'SELECT "firstName", "lastName", type FROM participants WHERE id = 990117') == 'Fixture|Cycle release|JEUNE' ]]
}

# La lignée de production d'origine n'est plus reconstructible depuis l'arbre : ses
# migrations ne font plus partie du dépôt, et la dernière publication prod est l'arbre de
# main, où NeonManagedIdentity1792100000000 passe avant ProdManagedIdentity1792200000000.
# Rejouée sur une base vide, la publication précédente s'arrête donc sur
# NeonManagedIdentity, qui exige une connexion Neon absente de cette répétition, et toute
# la transaction est annulée.
#
# La production, elle, a déjà cette migration à son registre : elle s'y est enregistrée
# sans transformation, les colonnes d'identité managée étant déjà posées par
# ProdManagedIdentity1792200000000. La répétition part donc du même registre :
# NeonManagedIdentity y est marquée appliquée, et ProdManagedIdentity pose ensuite la
# paire de colonnes que la production possède, avec exactement son DDL (celui qui a
# tourné lors de la publication du 30/12 à 00:11 : neon_auth_id varchar(128),
# neon_auth_issuer text, CHK_users_managed_identity_pair, UQ_users_managed_identity).
seed_prod_managed_identity_registry() {
  sql 'CREATE TABLE IF NOT EXISTS "migrations" ("id" serial PRIMARY KEY, "timestamp" bigint NOT NULL, "name" varchar NOT NULL)'
  sql "INSERT INTO \"migrations\" (\"timestamp\", \"name\") SELECT 1792100000000, 'NeonManagedIdentity1792100000000' WHERE NOT EXISTS (SELECT 1 FROM \"migrations\" WHERE \"name\" = 'NeonManagedIdentity1792100000000')"
}

if [[ -n ${PREVIOUS_SHA-} ]]; then
  [[ "$PREVIOUS_SHA" =~ ^[a-f0-9]{40}$ && "$GITHUB_SHA" =~ ^[a-f0-9]{40}$ ]]
  [[ "$PREVIOUS_RUNTIME" =~ ^ghcr\.io/manudss/(intranet-allegria-2027|alegria-2027-relais)-vps-production@sha256:[a-f0-9]{64}$ &&
     "$PREVIOUS_MIGRATION" =~ ^ghcr\.io/manudss/(intranet-allegria-2027|alegria-2027-relais)-vps-production@sha256:[a-f0-9]{64}$ ]]
  seed_prod_managed_identity_registry
  migrate "$PREVIOUS_MIGRATION"
  previous_base="http://$(launch "$project-previous" "$PREVIOUS_RUNTIME")"
  smoke "$previous_base"
  empty
  sql "INSERT INTO participants (id, \"firstName\", \"lastName\") VALUES (990117, 'Fixture', 'Cycle release')"
  participant_count=1
  verify_fixture
else
  # Première publication d'un paquet : aucune publication antérieure à rejouer, mais la base
  # de production a déjà NeonManagedIdentity à son registre. On part du même registre, sinon
  # la répétition s'arrête sur cette migration qui exige une connexion Neon.
  seed_prod_managed_identity_registry
fi
migrate
[[ $(inventory | jq -er '.pending | tostring') == 0 ]]
if [[ -n ${PREVIOUS_SHA-} ]]; then
  verify_fixture
  smoke "$previous_base"
  # Restart rather than measuring only the already-running process after DDL.
  docker restart "$project-previous"
  # Docker may reallocate an ephemeral published port on restart.
  previous_base="http://$(loopback_port "$project-previous")"
  smoke "$previous_base"
  docker stop "$project-previous"
fi
empty "$participant_count"
before=$(sql 'SELECT count(*) FROM migrations')
[[ "$before" =~ ^[1-9][0-9]*$ ]]
sql 'CREATE SCHEMA candidate_rehearsal; CREATE TABLE candidate_rehearsal.sentinel (id int); INSERT INTO candidate_rehearsal.sentinel VALUES (907)'
migrate
[[ $(sql 'SELECT count(*) FROM migrations') == "$before" ]]
[[ $(sql 'SELECT id FROM candidate_rehearsal.sentinel') == 907 ]]
empty "$participant_count"

base="http://$(launch "$api" "$runtime")"
if ! smoke "$base"; then
  docker logs --tail 150 "$api"
  exit 1
fi
# Private smoke exercises the same production setting used before publishing.
[[ $(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' "$base/api/docs-json") == 404 ]]
empty "$participant_count"
if [[ "$participant_count" == 1 ]]; then verify_fixture; fi
printf 'Validated %s migrations; replay unchanged; no demo seed (only the explicit participant fixture when rehearsing a previous runtime).\n' "$before"
if [[ -n ${PREVIOUS_SHA-} ]]; then
  jq -n --arg previous "$PREVIOUS_SHA" --arg candidate "$GITHUB_SHA" '{previous_sha:$previous, candidate_sha:$candidate, previous_runtime_expanded_schema:"pass", previous_runtime_rehearsal:"measured"}' > migration-evidence.json
fi
