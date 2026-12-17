#!/usr/bin/env bash
# Manual database dump before a risky change (migration, cleanup job, bulk delete).
#
# Usage:  DIRECT_URL=... scripts/backup-now.sh [label]
# Writes backups/<UTC time>[-label].dump (gitignored).
# Restore into an empty, migrated database:
#   pg_restore --dbname="$URL" --data-only --no-owner --no-privileges --single-transaction <file>
# shortcut: the local file is unencrypted on your own disk; the nightly CI backup is encrypted.
set -euo pipefail

: "${DIRECT_URL:?set DIRECT_URL (Supabase session pooler, port 5432)}"

mkdir -p backups
out="backups/$(date -u +%Y%m%d-%H%M%S)${1:+-$1}.dump"
pg_dump "$DIRECT_URL" --format=custom --schema=public --no-owner --no-privileges --file="$out"
echo "wrote $out ($(du -h "$out" | cut -f1))"
