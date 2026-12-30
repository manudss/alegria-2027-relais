#!/usr/bin/env bash
# Isolated test: docker restart moves the published port of the old image.
set -euo pipefail
candidate=${1:-$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)/check-candidate.sh}
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export FIXTURE="$tmp" GITHUB_SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa PREVIOUS_SHA=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
export PREVIOUS_RUNTIME="ghcr.io/manudss/intranet-allegria-2027-vps-production@sha256:$(printf '%064d' 1)"
export PREVIOUS_MIGRATION="ghcr.io/manudss/intranet-allegria-2027-vps-production@sha256:$(printf '%064d' 2)"
mkdir "$tmp/bin"
export PATH="$tmp/bin:$PATH"
cp -- "$candidate" "$tmp/check-candidate.sh"
cat > "$tmp/bin/docker" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  network|stop|rm) ;;
  port)
    case "$2" in
      *-previous) if [[ -f "$FIXTURE/restarted" ]]; then echo 127.0.0.1:32769; else echo 127.0.0.1:32768; fi ;;
      *-api) echo 127.0.0.1:32770 ;;
      *) exit 12 ;;
    esac ;;
  restart) [[ "$2" == *-previous ]]; touch "$FIXTURE/restarted" ;;
  run) if [[ "$*" == *migration-inventory.cjs* ]]; then echo '{"pending":0}'; fi ;;
  logs) exit 14 ;;
  exec)
    case "$3" in
      pg_isready) : ;;
      psql)
        statement=${@: -1}
        case "$statement" in
          'SELECT (SELECT count(*) FROM users),'*) if [[ -f "$FIXTURE/participant" ]]; then echo '0|1|0'; else echo '0|0|0'; fi ;;
          'INSERT INTO participants '*) touch "$FIXTURE/participant" ;;
          'SELECT "firstName", "lastName", type FROM participants '*) echo 'Fixture|Cycle release|JEUNE' ;;
          'SELECT count(*) FROM migrations') echo 53 ;;
          'CREATE TABLE IF NOT EXISTS "migrations"'*) : ;;
          'INSERT INTO "migrations" '*) [[ "$statement" == *NeonManagedIdentity1792100000000* ]] ;;
          'CREATE SCHEMA candidate_rehearsal;'*) touch "$FIXTURE/sentinel" ;;
          'SELECT id FROM candidate_rehearsal.sentinel') [[ -f "$FIXTURE/sentinel" ]]; echo 907 ;;
          *) exit 15 ;;
        esac ;;
      *) exit 16 ;;
    esac ;;
  *) exit 17 ;;
esac
STUB
cat > "$tmp/bin/curl" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
case "${@: -1}" in
  'http://127.0.0.1:32768/health') [[ ! -f "$FIXTURE/restarted" ]] ;;
  'http://127.0.0.1:32769/health') [[ -f "$FIXTURE/restarted" ]] ;;
  'http://127.0.0.1:32770/health') : ;;
  'http://127.0.0.1:32770/api/docs-json') echo 404 ;;
  *) exit 23 ;;
esac
STUB
cat > "$tmp/smoke.sh" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
curl -fSs "$1/health"
printf '%s\n' "$1" >> "$FIXTURE/smoke.log"
STUB
printf '%s\n' '#!/usr/bin/env bash' 'exit 0' > "$tmp/bin/sleep"
chmod +x "$tmp/bin/"*
cd "$tmp"
bash ./check-candidate.sh alegria-vps-candidate:fixture alegria-vps-candidate:migrate-fixture
mapfile -t measured < smoke.log
[[ ${#measured[@]} == 4 && ${measured[*]} == 'http://127.0.0.1:32768 http://127.0.0.1:32768 http://127.0.0.1:32769 http://127.0.0.1:32770' ]]
jq -e --arg old "$PREVIOUS_SHA" --arg new "$GITHUB_SHA" '.previous_sha==$old and .candidate_sha==$new and .previous_runtime_rehearsal=="measured"' migration-evidence.json
