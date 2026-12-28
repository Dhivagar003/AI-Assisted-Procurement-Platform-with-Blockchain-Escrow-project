#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${PGSERVICE:?configure pg_service.conf}" "${BACKUP_DIR:?set private backup directory}"
mkdir -p "$BACKUP_DIR"
out="$BACKUP_DIR/storeverse-$(date -u +%Y%m%dT%H%M%SZ).dump"
tmp=$(mktemp "$BACKUP_DIR/.backup.XXXXXXXX")
trap 'rm -f "$tmp"' EXIT
pg_dump --no-owner --format=custom --schema=public --file="$tmp"
pg_restore --list "$tmp" >/dev/null
mv "$tmp" "$out"
sha256sum "$out" >"$out.sha256"
