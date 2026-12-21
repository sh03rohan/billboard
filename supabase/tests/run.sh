#!/usr/bin/env bash
# Runs the schema + workflow tests against a throw-away database on a local
# PostgreSQL server (no Supabase stack required).
#   PGHOST/PGUSER may be set as usual. Usage: bash supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=viceboard_test_$$
createdb "$DB"
trap 'dropdb --if-exists "$DB"' EXIT
psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f supabase/tests/supabase_shim.sql >/dev/null
for f in supabase/migrations/*.sql; do psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f" >/dev/null 2>&1 || psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f"; done
psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f supabase/tests/workflow_test.sql | grep -E 'PASSED|ERROR' || true
