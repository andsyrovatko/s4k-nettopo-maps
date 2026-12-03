#!/bin/sh
set -eu

# Check whether a path is a mountpoint itself or resides inside a read-only mount
# (e.g. /app/data/hosts:ro or any custom :ro bind mount under /app/data or /app/logs).
is_protected_mount() {
  target="$1"
  awk -v p="$target" '
    $2 == p { found = 1; exit }
    index(p, $2 "/") == 1 && ("," $4 ",") ~ /,ro,/ { found = 1; exit }
    END { exit !found }
  ' /proc/mounts 2>/dev/null
}

fix_ownership() {
  dir="$1"
  [ -d "$dir" ] || return 0

  node_uid="$(id -u node)"
  node_gid="$(id -g node)"

  if [ "$(stat -c '%u:%g' "$dir" 2>/dev/null || echo '')" != "${node_uid}:${node_gid}" ]; then
    chown "${node_uid}:${node_gid}" "$dir" 2>/dev/null || true
  fi

  # Traverse children, explicitly pruning /app/data/hosts and skipping any nested/read-only mounts
  find "$dir" -mindepth 1 \
    \( -path "/app/data/hosts" -o -path "/app/data/hosts/*" \) -prune -o \
    \( ! -user node -o ! -group node \) -print | while IFS= read -r entry; do
      if is_protected_mount "$entry"; then
        continue
      fi
      chown "${node_uid}:${node_gid}" "$entry" 2>/dev/null || true
    done
}

if [ "$(id -u)" = "0" ]; then
  mkdir -p /app/data /app/data/uploads /app/data/backups /app/logs 2>/dev/null || true
  fix_ownership /app/data
  fix_ownership /app/logs
  exec su-exec node "$@"
fi

exec "$@"
