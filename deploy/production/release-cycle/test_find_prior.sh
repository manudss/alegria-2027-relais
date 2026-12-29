#!/usr/bin/env bash
set -euo pipefail
source_script=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)/find-prior.sh
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/bin" "$tmp/repo"
cd "$tmp/repo"
git init -q
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q --allow-empty -m previous
export FIXTURE_PRIOR=$(git rev-parse HEAD)
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q --allow-empty -m candidate
export GITHUB_SHA=$(git rev-parse HEAD)
export GITHUB_REPOSITORY=manudss/intranet-allegria-2027 GITHUB_REF=refs/heads/prod GITHUB_EVENT_NAME=push RUNNER_TEMP="$tmp"
export PATH="$tmp/bin:$PATH"
cat > "$tmp/bin/gh" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
case "$*" in
  'api -X GET repos/manudss/intranet-allegria-2027/actions/workflows/vps-production.yml/runs '*)
    if [[ $FIXTURE_MODE == no-history ]]; then printf '%s\n' '{"workflow_runs":[]}'; exit 0; fi
    jq -nc --arg sha "$FIXTURE_PRIOR" '{workflow_runs:[{id:10101,head_sha:$sha,head_branch:"prod",head_repository:{full_name:"manudss/intranet-allegria-2027"},path:".github/workflows/vps-production.yml",status:"completed",conclusion:"success"}]}' ;;
  'api -X GET repos/manudss/intranet-allegria-2027/actions/runs/10101/artifacts '*)
    if [[ $FIXTURE_MODE == legacy ]]; then printf '%s\n' '{"artifacts":[]}'; exit 0; fi
    jq -nc --arg name "alegria-prod-release-$FIXTURE_PRIOR" '{artifacts:[{name:$name,expired:false}]}' ;;
  'run download 10101 --repo manudss/intranet-allegria-2027 --name '*)
    [[ $FIXTURE_MODE == recorded || $FIXTURE_MODE == invalid ]]
    [[ $# == 9 && $8 == --dir && $7 == "alegria-prod-release-$FIXTURE_PRIOR" ]]
    sha=$FIXTURE_PRIOR; if [[ $FIXTURE_MODE == invalid ]]; then sha=$GITHUB_SHA; fi
    jq -nc --arg sha "$sha" '{version:1,branch:"prod",sha:$sha,publication_run:"10101",runtime_digest:("sha256:"+("a"*64)),migration_digest:("sha256:"+("b"*64))}' > "${9}/release.json" ;;
  *) printf '%s\n' 'unexpected GitHub request in isolated fixture' >&2; exit 41 ;;
esac
STUB
chmod +x "$tmp/bin/gh"
for mode in no-history legacy; do
  out=$(FIXTURE_MODE="$mode" bash "$source_script")
  [[ -z "$out" ]]
done
out=$(FIXTURE_MODE=recorded bash "$source_script")
IFS=$'\t' read -r sha runtime migration <<< "$out"
[[ "$sha" == "$FIXTURE_PRIOR" && "$runtime" =~ ^sha256:a{64}$ && "$migration" =~ ^sha256:b{64}$ ]]
pr_out=$(FIXTURE_MODE=recorded GITHUB_EVENT_NAME=pull_request GITHUB_BASE_REF=prod GITHUB_REF=refs/pull/123/merge PR_REHEARSAL=true bash "$source_script")
[[ "$pr_out" == "$out" ]]
if FIXTURE_MODE=recorded GITHUB_EVENT_NAME=pull_request GITHUB_BASE_REF=prod GITHUB_REF=refs/pull/123/merge PR_REHEARSAL=false bash "$source_script"; then
  echo 'Unexpected PR was allowed to load history' >&2; exit 1
fi
if FIXTURE_MODE=invalid bash "$source_script"; then
  echo 'Mismatched prior release was accepted' >&2
  exit 1
fi
printf '%s\n' 'Prior publication fixture passed: no history, legacy history, prior digest pair and mismatch.'
