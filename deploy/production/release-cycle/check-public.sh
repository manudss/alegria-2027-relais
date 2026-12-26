#!/usr/bin/env bash
# Independent DNS and certificate validation from GitHub, never from a fake Host header.
set -euo pipefail
probe() { curl --silent --show-error --connect-timeout 4 --max-time 12 --proto '=https' "$@"; }
for host in intranet.alegria2027.fr site.alegria2027.fr m.alegria2027.fr; do
  base="https://$host"
  probe --fail "$base/health" | jq -e '.environment == "production" and .status == "ok" and .database == "up"' >/dev/null
  html=$(probe --fail "$base/")
  [[ "$html" == *'<app-root'* ]]
  asset=$(grep -oE 'src="main-[A-Za-z0-9]+\.js"' <<< "$html" | head -1 | cut -d '"' -f2)
  [[ -n "$asset" ]]
  probe --fail -o /dev/null -w '%{content_type}' "$base/$asset" | grep -Eq 'javascript|ecmascript'
  code=$(probe -o /dev/null -w '%{http_code}' "$base/api/users/me")
  [[ "$code" == 401 || "$code" == 403 ]]
  [[ $(probe -o /dev/null -w '%{http_code}' "$base/api/docs-json") == 404 ]]
  printf '%s: DNS, TLS, API et bundle vérifiés.\n' "$base"
done
