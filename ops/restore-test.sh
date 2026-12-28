#!/usr/bin/env bash
set -euo pipefail
: "${RESTORE_SERVICE:?use an isolated Supabase staging database}" "${1:?backup filename}"
[[ "$RESTORE_SERVICE" != "${PGSERVICE:-}" && "$RESTORE_SERVICE" = restore_test_* ]]
export PGSERVICE="$RESTORE_SERVICE"
sha256sum --check "$1.sha256"
[[ $(psql -XAtc "select to_regclass('public.invoices') is null and to_regclass('auth.users') is not null") == t ]]
pg_restore --single-transaction --exit-on-error --no-owner --dbname="service=$PGSERVICE" "$1"
psql -X -v ON_ERROR_STOP=1 -c 'select count(*) from public.invoices' -c 'select count(*) from public.delivery_jobs'
