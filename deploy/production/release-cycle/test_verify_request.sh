#!/usr/bin/env bash
# Exact-run validation contract, offline. All GitHub results are fixtures.
set -euo pipefail
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
mkdir "$fixture/bin"
export PATH="$fixture/bin:$PATH" RUNNER_TEMP="$fixture"
export GITHUB_REPOSITORY=manudss/intranet-allegria-2027 GITHUB_REF=refs/heads/prod GITHUB_EVENT_NAME=workflow_dispatch
export GITHUB_SHA=1111111111111111111111111111111111111111 GITHUB_RUN_ID=4321 GITHUB_RUN_ATTEMPT=1
export ACTIVE=none ROLLBACK_TO='' PUBLICATION=1234 OP=prepare
export MIGRATION_POLICY=no-pending MIGRATION_EVIDENCE='' FIXTURE=good
cat > "$fixture/bin/gh" <<'R9BP'
#!/usr/bin/env bash
set -euo pipefail
case "$1 $2" in
  'api repos/manudss/intranet-allegria-2027/git/ref/heads/prod')
    printf '%s\n' "$GITHUB_SHA"
    ;;
  'api repos/manudss/intranet-allegria-2027/actions/runs/1234'|'api repos/manudss/intranet-allegria-2027/actions/runs/5678')
    path=.github/workflows/vps-production.yml; sha=$GITHUB_SHA; repo=$GITHUB_REPOSITORY
    [[ "$2" != */5678 ]] || path=.github/workflows/ci.yml
    [[ "$FIXTURE" != wrong-sha ]] || sha=5555555555555555555555555555555555555555
    [[ "$FIXTURE" != wrong-repo ]] || repo=example/other
    jq -n --arg sha "$sha" --arg path "$path" --arg repo "$repo" \
      '{path:$path,head_repository:{full_name:$repo},head_branch:"prod",head_sha:$sha,event:"push",status:"completed",conclusion:"success"}'
    ;;
  'api repos/manudss/intranet-allegria-2027/compare/'*)
    # The active revision must be an ancestor of the rehearsed previous release.
    [[ "$FIXTURE" != evidence-compare-error ]] || exit 1
    [[ "$FIXTURE" == evidence-ancestor ]] && printf 'ahead\n' || printf 'diverged\n'
    ;;
  'run download')
    dest=${@: -1}
    runtime=sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
    migration=sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
    [[ "$FIXTURE" != fake-digest ]] || runtime=latest
    jq -n --arg sha "$GITHUB_SHA" --arg runtime "$runtime" --arg migration "$migration" \
      '{version:1,branch:"prod",sha:$sha,publication_run:"1234",ci_run:"5678",runtime_digest:$runtime,migration_digest:$migration}' > "$dest/release.json"
    if [[ "$FIXTURE" == evidence || "$FIXTURE" == evidence-ancestor || "$FIXTURE" == evidence-compare-error ]]; then
      jq -n --arg candidate "$GITHUB_SHA" '{candidate_sha:$candidate,previous_sha:"7777777777777777777777777777777777777777",previous_runtime_expanded_schema:"pass",previous_runtime_rehearsal:"measured"}' > "$dest/migration-evidence.json"
    fi
    ;;
  *) exit 9 ;;
esac
R9BP
chmod 0755 "$fixture/bin/gh"
script=$(dirname "$0")/verify-request.sh
assert_refused() {
  if bash "$script" > "$fixture/refusal.log" 2>&1; then
    printf 'Unexpected approval: %s\n' "$FIXTURE" >&2
    exit 1
  fi
}
receipt="$RUNNER_TEMP/alegria-release-request.json"
bash "$script"
jq -e '.operation == "prepare" and .release.publication_run == "1234" and .replace_rollback == true' "$receipt" >/dev/null
# prepare alone carries the rollback-slot replacement; validate never does.
OP=validate bash "$script"
jq -e '.operation == "validate" and .replace_rollback == false and .migration_policy == "no-pending" and .release.publication_run == "1234"' "$receipt" >/dev/null
# deploy is the one-click chain: its verified request is a prepare.
OP=deploy bash "$script"
jq -e '.operation == "prepare" and .replace_rollback == true and .release.publication_run == "1234"' "$receipt" >/dev/null
OP=prepare
for FIXTURE in wrong-sha wrong-repo fake-digest; do assert_refused; done
export MIGRATION_POLICY=expand-only MIGRATION_EVIDENCE=https://github.com/manudss/intranet-allegria-2027/actions/runs/1234
export ACTIVE=7777777777777777777777777777777777777777
FIXTURE=good assert_refused
FIXTURE=evidence bash "$script"
ACTIVE=8888888888888888888888888888888888888888 FIXTURE=evidence assert_refused
# A failed ancestry check must refuse, never approve.
ACTIVE=8888888888888888888888888888888888888888 FIXTURE=evidence-compare-error assert_refused
# A published but never activated release still covers the active image when it descends from it.
ACTIVE=8888888888888888888888888888888888888888 FIXTURE=evidence-ancestor bash "$script"
jq -e '.operation == "prepare" and .migration_policy == "expand-only" and .expected_active == "8888888888888888888888888888888888888888"' "$receipt" >/dev/null
OP=rollback EXPECTED=unused PUBLICATION='' ROLLBACK_TO=none MIGRATION_POLICY=no-pending MIGRATION_EVIDENCE='' bash "$script"
jq -e '.operation == "rollback" and .release == null and .rollback_to == "none"' "$receipt" >/dev/null
printf 'Verified release-run receipts, active compatibility, explicit rollback and malformed refusals.\n'
