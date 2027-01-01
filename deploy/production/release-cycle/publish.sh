#!/usr/bin/env bash
set -euo pipefail
[[ ( "$GITHUB_REPOSITORY" == manudss/intranet-allegria-2027 || "$GITHUB_REPOSITORY" == manudss/alegria-2027-relais ) && "$GITHUB_REF" == refs/heads/prod && "$GITHUB_EVENT_NAME" == push ]]
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ && "$GITHUB_RUN_ID" =~ ^[1-9][0-9]+$ && "$CI_RUN" =~ ^[1-9][0-9]+$ ]]
[[ "$LOCAL" == alegria-vps-candidate && "$REGISTRY_IMAGE" =~ ^ghcr\.io/manudss/(intranet-allegria-2027|alegria-2027-relais)-vps-production$ ]]
prod_is_current() { [[ $(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/prod" --jq .object.sha) == "$GITHUB_SHA" ]]; }
prod_is_current
publish() {
  local tag=$1 remote digest id actual
  remote="$REGISTRY_IMAGE:$tag"
  id=$(docker image inspect "$LOCAL:$tag" --format '{{.Id}}')
  docker tag "$LOCAL:$tag" "$remote"
  docker push "$remote" >&2
  digest=$(docker image inspect "$remote" --format '{{json .RepoDigests}}' | jq -er --arg prefix "$REGISTRY_IMAGE@" '
    [.[] | select(startswith($prefix))] | select(length == 1) | .[0] | split("@")[1] | select(test("^sha256:[a-f0-9]{64}$"))')
  docker pull "$REGISTRY_IMAGE@$digest" >&2
  actual=$(docker image inspect "$REGISTRY_IMAGE@$digest" --format '{{.Id}}')
  [[ "$id" == "$actual" && $(docker image inspect "$REGISTRY_IMAGE@$digest" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}') == "$GITHUB_SHA" ]]
  printf '%s\n' "$digest"
}
runtime=$(publish "$GITHUB_SHA")
migration=$(publish "migrate-$GITHUB_SHA")
[[ "$runtime" != "$migration" ]]
prod_is_current
mkdir -p publication
jq -n --arg sha "$GITHUB_SHA" --arg run "$GITHUB_RUN_ID" --arg ci "$CI_RUN" --arg runtime "$runtime" --arg migration "$migration" \
  '{version:1, branch:"prod", sha:$sha, publication_run:$run, ci_run:$ci, runtime_digest:$runtime, migration_digest:$migration}' > publication/release.json
cp -r runtime-inventory publication/runtime-inventory
if [[ -f migration-evidence.json ]]; then cp migration-evidence.json publication/; fi
cat publication/release.json >> "$GITHUB_STEP_SUMMARY"
