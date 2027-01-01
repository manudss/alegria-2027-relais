#!/usr/bin/env bash
# Fetch only a prior, successful, exact prod publication. Missing history means no ability to rehearse DDL.
set -euo pipefail
case "$GITHUB_REPOSITORY" in manudss/intranet-allegria-2027|manudss/alegria-2027-relais) ;; *) exit 1 ;; esac
if [[ "$GITHUB_EVENT_NAME" == pull_request ]]; then
  [[ ${PR_REHEARSAL-} == true && ${GITHUB_BASE_REF-} == prod && "$GITHUB_REF" =~ ^refs/pull/[1-9][0-9]*/merge$ ]]
else
  [[ "$GITHUB_REF" == refs/heads/prod && "$GITHUB_EVENT_NAME" == push ]]
fi
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]]
rows=$(gh api -X GET "repos/$GITHUB_REPOSITORY/actions/workflows/vps-production.yml/runs" \
  -f event=push -f branch=prod -f status=success -f per_page=20 |
  jq -cer --arg sha "$GITHUB_SHA" --arg repo "$GITHUB_REPOSITORY" '[.workflow_runs[] |
    select(.head_sha != $sha and .head_branch == "prod" and .head_repository.full_name == $repo and .path == ".github/workflows/vps-production.yml" and .status == "completed" and .conclusion == "success") ]')
[[ $(jq length <<< "$rows") -gt 0 ]] || exit 0
# Pre-cycle workflow runs did not carry this artifact, so absence is expected during bootstrap.
while IFS=$'\t' read -r run sha; do
  [[ "$run" =~ ^[1-9][0-9]+$ && "$sha" =~ ^[a-f0-9]{40}$ ]]
  git merge-base --is-ancestor "$sha" "$GITHUB_SHA" || continue
  artifact="alegria-prod-release-$sha"
  details=$(gh api -X GET "repos/$GITHUB_REPOSITORY/actions/runs/$run/artifacts" -f name="$artifact")
  [[ $(jq -r --arg name "$artifact" '[.artifacts[]|select(.name==$name and .expired==false)]|length' <<< "$details") == 1 ]] || continue
  out=$(mktemp -d "$RUNNER_TEMP/alegria-prior.XXXXXXXX")
  trap 'rm -rf -- "$out"' EXIT
  gh run download "$run" --repo "$GITHUB_REPOSITORY" --name "$artifact" --dir "$out" >&2
  jq -er --arg sha "$sha" --arg run "$run" '
    select(.version == 1 and .branch == "prod" and .sha == $sha and .publication_run == $run and
      (.runtime_digest | test("^sha256:[a-f0-9]{64}$")) and (.migration_digest | test("^sha256:[a-f0-9]{64}$")) and
      .runtime_digest != .migration_digest) | [.sha, .runtime_digest, .migration_digest] | @tsv' "$out/release.json"
  exit 0
done < <(jq -r '.[]|[.id,.head_sha]|@tsv' <<< "$rows")
