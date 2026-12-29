#!/usr/bin/env bash
set -euo pipefail
[[ "$GITHUB_REPOSITORY" == manudss/intranet-allegria-2027 && "$GITHUB_REF" == refs/heads/prod && "$GITHUB_EVENT_NAME" == workflow_dispatch ]]
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ && "$GITHUB_RUN_ID" =~ ^[1-9][0-9]+$ && "$GITHUB_RUN_ATTEMPT" =~ ^[1-9][0-9]*$ ]]
[[ $(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/prod" --jq .object.sha) == "$GITHUB_SHA" ]]
[[ "$MIGRATION_POLICY" == no-pending || "$MIGRATION_POLICY" == expand-only ]]
[[ "$OP" == prepare || "$OP" == deploy || ( "$MIGRATION_POLICY" == no-pending && -z "$MIGRATION_EVIDENCE" ) ]]
sha_or_none() { [[ "$1" == none || "$1" =~ ^[0-9a-f]{40}$ ]]; }
verified_run() {
  local run=$1 path=$2
  gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run" |
    jq -e --arg path "$path" --arg repo "$GITHUB_REPOSITORY" --arg sha "$GITHUB_SHA" '
      .path == $path and .head_repository.full_name == $repo and
      .head_branch == "prod" and .head_sha == $sha and .event == "push" and
      .status == "completed" and .conclusion == "success"' >/dev/null
}
release=null
replace_rollback=false
case "$OP" in
  status|probe)
    [[ -z "$PUBLICATION$ACTIVE$ROLLBACK_TO" ]]
    ;;
  prepare|deploy|validate|activate)
    sha_or_none "$ACTIVE"
    # Two slots: whenever a rollback target is recorded it is the inactive slot, so
    # every prepare replaces it. The former confirm string only restated that fact.
    # The guardrails that matter stay here and on the host: the exact publication of
    # the head of prod, the active revision read from the broker, and a separate
    # validate run before activate.
    if [[ "$OP" == prepare || "$OP" == deploy ]]; then
      replace_rollback=true
    fi
    [[ -z "$ROLLBACK_TO" && "$PUBLICATION" =~ ^[1-9][0-9]+$ ]]
    verified_run "$PUBLICATION" .github/workflows/vps-production.yml
    out=$(mktemp -d "$RUNNER_TEMP/alegria-published.XXXXXXXX")
    trap 'rm -rf -- "$out"' EXIT
    gh run download "$PUBLICATION" --repo "$GITHUB_REPOSITORY" --name "alegria-prod-release-$GITHUB_SHA" --dir "$out"
    release=$(jq -ce --arg sha "$GITHUB_SHA" --arg run "$PUBLICATION" '
      select(type == "object" and (keys | sort) == ["branch","ci_run","migration_digest","publication_run","runtime_digest","sha","version"] and
        .version == 1 and .branch == "prod" and .sha == $sha and .publication_run == $run and
        (.ci_run | test("^[1-9][0-9]+$")) and
        (.runtime_digest | test("^sha256:[a-f0-9]{64}$")) and (.migration_digest | test("^sha256:[a-f0-9]{64}$")) and
        .runtime_digest != .migration_digest)' "$out/release.json")
    verified_run "$(jq -er .ci_run <<< "$release")" .github/workflows/ci.yml
    if [[ "$MIGRATION_POLICY" == expand-only ]]; then
      [[ "$MIGRATION_EVIDENCE" == "https://github.com/$GITHUB_REPOSITORY/actions/runs/$PUBLICATION" ]]
      # The publication workflow must have run the expanded-schema compatibility test, not merely published images.
      jq -e --arg sha "$GITHUB_SHA" '.candidate_sha == $sha and .previous_runtime_expanded_schema == "pass" and .previous_runtime_rehearsal == "measured"' \
        "$out/migration-evidence.json" >/dev/null
      previous=$(jq -er .previous_sha "$out/migration-evidence.json")
      if [[ "$previous" != "$ACTIVE" ]]; then
        # The rehearsal may have been run with a later release that was published but never
        # activated. It still covers the active image when that release descends from it,
        # so a batched publication cannot deadlock the cycle. Anything else is refused.
        [[ "$(gh api "repos/$GITHUB_REPOSITORY/compare/$ACTIVE...$previous" --jq .status)" == ahead ]]
      fi
    else
      [[ -z "$MIGRATION_EVIDENCE" ]]
    fi
    ;;
  rollback)
    [[ -z "$PUBLICATION" && "$ACTIVE" != none && "$ACTIVE" != "$ROLLBACK_TO" ]]
    sha_or_none "$ACTIVE"
    sha_or_none "$ROLLBACK_TO"
    ;;
  *) exit 2 ;;
esac
# deploy is the one-click chain: its first request is a prepare, and the operate job
# then sends validate and activate itself.
[[ "$OP" == deploy ]] && op=prepare || op=$OP
jq -cn --arg op "$op" --arg active "$ACTIVE" --arg rollback "$ROLLBACK_TO" --arg policy "$MIGRATION_POLICY" \
  --arg evidence "$MIGRATION_EVIDENCE" --arg run "$GITHUB_RUN_ID" --arg attempt "$GITHUB_RUN_ATTEMPT" --argjson release "$release" --argjson replace "$replace_rollback" \
  '{version:1,operation:$op,expected_active:$active,rollback_to:$rollback,migration_policy:$policy,migration_evidence:$evidence,operation_run:$run,attempt:$attempt,release:$release,replace_rollback:$replace}' \
  > "$RUNNER_TEMP/alegria-release-request.json"
