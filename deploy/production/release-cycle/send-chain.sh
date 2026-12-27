#!/usr/bin/env bash
# One dispatch, three broker operations: prepare, validate, then activate.
#
# Each step is still a separate request to the broker, with the same checks as a
# hand-driven cycle: the publication of the exact head of prod, the active revision
# read from the host, the migration policy and its rehearsal receipt. The chain
# stops at the first refusal, so a failed validation never activates anything, and
# the broker still refuses to activate without a validation pass of its own.
#
# Only the click between validate and activate disappears.
set -euo pipefail
[[ "$GITHUB_REPOSITORY" == manudss/intranet-allegria-2027 && "$GITHUB_REF" == refs/heads/prod && "$GITHUB_EVENT_NAME" == workflow_dispatch ]]
[[ "$GITHUB_RUN_ID" =~ ^[1-9][0-9]+$ && "$GITHUB_RUN_ATTEMPT" =~ ^[1-9][0-9]*$ ]]
here=$(dirname "$0")
base="$RUNNER_TEMP/request/alegria-release-request.json"
send=${SEND_REQUEST:-$here/send-request.sh}
[[ -f "$base" && -f "$send" ]]
jq -e '.operation == "prepare" and .version == 1 and .release != null' "$base" >/dev/null
work=$(mktemp -d "$RUNNER_TEMP/alegria-chain.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT

step() { printf '\n### %s\n' "$1" >> "$GITHUB_STEP_SUMMARY"; }
send_step() {
  local request=$1 receipt=$2
  bash "$send" "$request" | tee "$receipt"
}

# 1. Prepare: the candidate lands in the private slot; nothing public moves.
step "prepare"
send_step "$base" "$work/prepare.out"
jq -e '.private != null and .private_validated == false and .active != null' "$work/prepare.out" >/dev/null

# 2. Validate: a distinct pass over the prepared slot. No DDL happens here, so the
#    migration policy is no-pending and carries no proof, exactly as the broker requires.
step "validate"
jq '.operation = "validate" | .replace_rollback = false
    | .migration_policy = "no-pending" | .migration_evidence = ""' "$base" > "$work/validate.json"
jq -e '.operation == "validate" and .migration_policy == "no-pending" and .migration_evidence == ""' \
  "$work/validate.json" >/dev/null
send_step "$work/validate.json" "$work/validate.out"
jq -e '.private_validated == true and .private != null' "$work/validate.out" >/dev/null

# 3. Activate: the broker's own receipt of the validation above is what allows it.
step "activate"
jq '.operation = "activate" | .replace_rollback = false
    | .migration_policy = "no-pending" | .migration_evidence = ""' "$base" > "$work/activate.json"
send_step "$work/activate.json" "$work/activate.out"
jq -e '.active_sha != null and .private == null' "$work/activate.out" >/dev/null
cp "$work/activate.out" "$RUNNER_TEMP/alegria-release-state.json"
jq -c '{active_sha, previous_sha, private_validated, slots: (.slots | map_values(.sha))}' "$RUNNER_TEMP/alegria-release-state.json"
