#!/usr/bin/env bash
# Install only the reviewed launcher and a restricted PUBLIC deploy key. No app, edge, or DB changes.
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
[[ $EUID == 0 && $# == 1 && -f $1 && ! -L $1 ]]
source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
root=/opt/alegria-production-neon
host_dir="$root/release-cycle"
account=alegria-release
home=/var/lib/alegria-release
rule=/etc/sudoers.d/alegria-neon-release-cycle
launcher=/usr/local/sbin/alegria-production-release
[[ ! -L "$root" && $(stat -c '%u:%g:%a' "$root") == 0:0:700 ]]
[[ -f "$root/.release-current" && ! -L "$root/.release-current" ]]
[[ -f "$root/.transport-lock" && ! -L "$root/.transport-lock" && $(stat -c '%u:%g:%a' "$root/.transport-lock") == 0:0:600 ]]
exec 9<>"$root/.transport-lock"
flock -n 9
[[ ! -L "$host_dir" && ! -L "$launcher" ]]
[[ $(wc -l < "$1") == 1 ]]
read -r kind key ignored < "$1"
[[ "$kind" == ssh-ed25519 && "$key" =~ ^[A-Za-z0-9+/=]{68}$ ]]
ssh-keygen -l -f "$1" | grep -q '(ED25519)$'
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
printf 'restrict,command="/usr/bin/sudo -n %s" %s %s\n' "$launcher" "$kind" "$key" > "$tmp/authorized_keys"
printf '%s ALL=(root) NOPASSWD: %s ""\n' "$account" "$launcher" > "$tmp/sudoers"
visudo -cf "$tmp/sudoers"
visudo -cf /etc/sudoers
if row=$(getent passwd "$account"); then
  [[ "$row" == "$account:"*":$home:/bin/bash" ]]
  [[ -f "$home/.ssh/authorized_keys" && ! -L "$home/.ssh/authorized_keys" && ! -L "$home" && ! -L "$home/.ssh" ]]
  [[ -f "$rule" && ! -L "$rule" ]]
  cmp -s "$tmp/authorized_keys" "$home/.ssh/authorized_keys"
  cmp -s "$tmp/sudoers" "$rule"
else
  for path in "$home" "$rule" "$launcher"; do [[ ! -e $path && ! -L $path ]]; done
  useradd --system --user-group --home-dir "$home" --no-create-home --shell /bin/bash "$account"
  install -d -o root -g "$account" -m 0750 -- "$home" "$home/.ssh"
  install -o root -g "$account" -m 0640 -- "$tmp/authorized_keys" "$home/.ssh/authorized_keys"
  install -o root -g root -m 0440 -- "$tmp/sudoers" "$rule"
fi
[[ $(stat -c '%U:%G:%a' "$home/.ssh/authorized_keys") == root:alegria-release:640 ]]
[[ $(stat -c '%U:%G:%a' "$rule") == root:root:440 ]]
visudo -cf /etc/sudoers
install -d -o root -g root -m 0700 -- "$host_dir"
# The package is public; keep the broker's Docker config independent of any existing login.
install -d -o root -g root -m 0700 -- "$host_dir/docker-config"
install -o root -g root -m 0755 -- "$source_dir/broker.py" "$launcher"
install -o root -g root -m 0644 -- "$source_dir/../smoke.sh" "$host_dir/smoke.sh"
install -o root -g root -m 0644 -- "$source_dir/../check-database.cjs" "$host_dir/check-database.cjs"
install -o root -g root -m 0644 -- "$source_dir/migration-inventory.cjs" "$host_dir/migration-inventory.cjs"
printf 'Dedicated restricted account installed; nothing exposed. Initialize separately after the private receipt.\n'
