#!/usr/bin/env bash
# Copies all app data from one Postgres to another (e.g. Neon -> Supabase),
# then compares row counts per table.
#
# Usage:  SOURCE_URL=... TARGET_URL=... scripts/migrate-db.sh
#   SOURCE_URL  old database (Neon direct URL)
#   TARGET_URL  new database (Supabase session pooler, port 5432); must be Postgres 17+
#               when using pg_restore 18 (it sends SET transaction_timeout)
# Before running: apply the migrations to the target
#   DIRECT_URL="$TARGET_URL" pnpm --filter @jh/db exec drizzle-kit migrate
# Env vars (not arguments) keep the URLs out of shell history and `ps`.
set -euo pipefail

: "${SOURCE_URL:?set SOURCE_URL}"
: "${TARGET_URL:?set TARGET_URL}"

# tr: Windows psql ends lines with CR.
q() { psql "$1" -X -A -t -v ON_ERROR_STOP=1 -c "$2" | tr -d '\r'; }

if [ "$(q "$TARGET_URL" "select to_regclass('public.users') is not null")" != t ]; then
  echo "target has no schema: run drizzle-kit migrate against it first" >&2
  exit 1
fi
if [ "$(q "$TARGET_URL" "select count(*) from users")" != 0 ]; then
  echo "target already has users; refusing to overwrite" >&2
  exit 1
fi

dump="$(mktemp -d)/data.dump"
trap 'rm -rf "$(dirname "$dump")"' EXIT

echo "dumping data from source..."
# Data only: the schema comes from our migrations, and Supabase owns `public` itself.
# pg_dump orders the tables so foreign keys are satisfied on restore.
pg_dump "$SOURCE_URL" --format=custom --data-only --schema=public \
  --no-owner --no-privileges --file="$dump"

echo "restoring into target..."
pg_restore --dbname="$TARGET_URL" --data-only --no-owner --no-privileges \
  --single-transaction --exit-on-error "$dump"

echo "comparing row counts..."
tables="$(q "$SOURCE_URL" "select tablename from pg_tables where schemaname = 'public' order by 1")"
bad=0
for t in $tables; do
  a="$(q "$SOURCE_URL" "select count(*) from public.\"$t\"")"
  b="$(q "$TARGET_URL" "select count(*) from public.\"$t\"")"
  flag=ok
  [ "$a" = "$b" ] || { flag=MISMATCH; bad=1; }
  printf '%-20s %8s %8s  %s\n' "$t" "$a" "$b" "$flag"
done
[ "$bad" = 0 ] && echo "all row counts match" || { echo "row counts differ" >&2; exit 1; }
