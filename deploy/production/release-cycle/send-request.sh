#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ "$GITHUB_REPOSITORY" == manudss/intranet-allegria-2027 && "$GITHUB_REF" == refs/heads/prod && "$GITHUB_EVENT_NAME" == workflow_dispatch ]]
[[ $(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/prod" --jq .object.sha) == "$GITHUB_SHA" ]]
[[ "${SSH_HOST:?}" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]+$ && -n "${SSH_KEY:?}" && -n "${SSH_KNOWN_HOSTS:?}" ]]
request=${1:-$RUNNER_TEMP/request/alegria-release-request.json}
[[ "$request" == "$RUNNER_TEMP"/alegria-chain.*/* || "$request" == "$RUNNER_TEMP/request/alegria-release-request.json" ]]
[[ -f "$request" && $(wc -c < "$request") -lt 8192 ]]
jq -e --arg run "$GITHUB_RUN_ID" --arg attempt "$GITHUB_RUN_ATTEMPT" '.operation_run == $run and .attempt == $attempt' "$request" >/dev/null
tmp=$(mktemp -d "$RUNNER_TEMP/alegria-ssh.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
printf '%s\n' "$SSH_KEY" > "$tmp/key"
printf '%s\n' "$SSH_KNOWN_HOSTS" > "$tmp/known_hosts"
unset SSH_KEY SSH_KNOWN_HOSTS GH_TOKEN SSH_AUTH_SOCK
[[ $(wc -l < "$tmp/known_hosts") -eq 1 ]]
read -r pinned kind key extra < "$tmp/known_hosts"
[[ "$pinned" == "$SSH_HOST" && "$kind" == ssh-ed25519 && "$key" =~ ^[A-Za-z0-9+/=]+$ && -z "$extra" ]]
ssh -F /dev/null -T -i "$tmp/key" -o IdentitiesOnly=yes -o BatchMode=yes \
  -o UserKnownHostsFile="$tmp/known_hosts" -o GlobalKnownHostsFile=/dev/null \
  -o StrictHostKeyChecking=yes -o HostKeyAlgorithms=ssh-ed25519 -o UpdateHostKeys=no \
  -o ConnectTimeout=12 -o ServerAliveInterval=15 "alegria-release@$SSH_HOST" < "$request" | tee -a "$GITHUB_STEP_SUMMARY"
