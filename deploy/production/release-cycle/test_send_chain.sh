#!/usr/bin/env bash
# One-click release chain, offline. The broker is a fixture that prints receipts.
set -euo pipefail
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
export RUNNER_TEMP="$fixture" GITHUB_REPOSITORY=manudss/intranet-allegria-2027 GITHUB_REF=refs/heads/prod GITHUB_EVENT_NAME=workflow_dispatch
export GITHUB_RUN_ID=9001 GITHUB_RUN_ATTEMPT=1 GITHUB_STEP_SUMMARY="$fixture/summary" SENT_LOG="$fixture/sent"
mkdir -p "$fixture/request"
base="$fixture/request/alegria-release-request.json"
jq -n '{version:1,operation:"prepare",expected_active:"1111111111111111111111111111111111111111",
  rollback_to:"",migration_policy:"expand-only",
  migration_evidence:"https://github.com/manudss/intranet-allegria-2027/actions/runs/900",
  operation_run:"9001",attempt:"1",replace_rollback:true,
  release:{version:1,branch:"prod",sha:"2222222222222222222222222222222222222222",publication_run:"900",
    ci_run:"901",runtime_digest:"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    migration_digest:"sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}}' > "$base"
: > "$SENT_LOG"
: > "$GITHUB_STEP_SUMMARY"

cat > "$fixture/send.sh" <<'R7QX'
#!/usr/bin/env bash
set -euo pipefail
request=$1
op=$(jq -r .operation "$request")
printf '%s\n' "$op" >> "$SENT_LOG"
case "$op" in
  prepare)
    jq -e '.replace_rollback == true and .migration_policy == "expand-only"' "$request" >/dev/null
    jq -n '{operation_run:"9001",active:"a",active_sha:"1111111111111111111111111111111111111111",
      previous:null,previous_sha:null,private:"b",private_validated:false,
      slots:{a:{sha:"1111111111111111111111111111111111111111",digest:"sha256:aa",port:18090}}}'
    ;;
  validate)
    jq -e '.migration_policy == "no-pending" and .migration_evidence == "" and .replace_rollback == false' "$request" >/dev/null
    [[ "${FAIL:-}" != validate ]] || { echo "refused" >&2; exit 1; }
    jq -n '{operation_run:"9001",active:"a",active_sha:"1111111111111111111111111111111111111111",
      previous:null,previous_sha:null,private:"b",private_validated:true,
      slots:{a:{sha:"1111111111111111111111111111111111111111",digest:"sha256:aa",port:18090},
             b:{sha:"2222222222222222222222222222222222222222",digest:"sha256:bb",port:18091}}}'
    ;;
  activate)
    [[ "${FAIL:-}" != activate ]] || { echo "refused" >&2; exit 1; }
    jq -n '{operation_run:"9001",active:"b",active_sha:"2222222222222222222222222222222222222222",
      previous:"a",previous_sha:"1111111111111111111111111111111111111111",private:null,private_validated:false,
      slots:{a:{sha:"1111111111111111111111111111111111111111",digest:"sha256:aa",port:18090},
             b:{sha:"2222222222222222222222222222222222222222",digest:"sha256:bb",port:18091}}}'
    ;;
  *) echo "unexpected operation $op" >&2; exit 3;;
esac
R7QX
chmod 0755 "$fixture/send.sh"
script=$(dirname "$0")/send-chain.sh

# The chain sends the three operations in order and records the final state.
SEND_REQUEST="$fixture/send.sh" bash "$script" > "$fixture/run.log"
[[ "$(tr '\n' ' ' < "$SENT_LOG")" == "prepare validate activate " ]]
jq -e '.active_sha == "2222222222222222222222222222222222222222"
       and .previous_sha == "1111111111111111111111111111111111111111"
       and .private == null' "$RUNNER_TEMP/alegria-release-state.json" >/dev/null

# A refused validation stops the chain: activation is never attempted.
: > "$SENT_LOG"
rm -f "$RUNNER_TEMP/alegria-release-state.json"
if FAIL=validate SEND_REQUEST="$fixture/send.sh" bash "$script" > "$fixture/refusal.log" 2>&1; then
  echo 'Unexpected activation after a refused validation' >&2
  exit 1
fi
[[ "$(tr '\n' ' ' < "$SENT_LOG")" == "prepare validate " ]]
[[ ! -f "$RUNNER_TEMP/alegria-release-state.json" ]]

# A refused activation is reported, never silently successful.
: > "$SENT_LOG"
rm -f "$RUNNER_TEMP/alegria-release-state.json"
if FAIL=activate SEND_REQUEST="$fixture/send.sh" bash "$script" > "$fixture/refusal.log" 2>&1; then
  echo 'Unexpected success after a refused activation' >&2
  exit 1
fi
[[ "$(tr '\n' ' ' < "$SENT_LOG")" == "prepare validate activate " ]]
[[ ! -f "$RUNNER_TEMP/alegria-release-state.json" ]]

# A request that is not a prepare is refused before anything is sent.
: > "$SENT_LOG"
cp "$base" "$fixture/base.bak"
jq '.operation = "activate"' "$base" > "$fixture/other.json"
mv "$fixture/other.json" "$base"
if SEND_REQUEST="$fixture/send.sh" bash "$script" > "$fixture/refusal.log" 2>&1; then
  echo 'Unexpected chain on a non-prepare request' >&2
  exit 1
fi
[[ ! -s "$SENT_LOG" ]]
mv "$fixture/base.bak" "$base"
printf 'Verified the one-click chain: order, migration policy per step, fail-stop and no silent success.\n'
