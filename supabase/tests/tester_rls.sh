#!/usr/bin/env bash
# Lance le test RLS sur un Postgres jetable (dossier temporaire, port 54329).
set -euo pipefail
BIN=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
DIR=$(mktemp -d)
chown -R postgres "$DIR" 2>/dev/null || true
run() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
trap 'run "\"$BIN/pg_ctl\" -D \"$DIR/data\" stop -m fast" >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
run "'$BIN/initdb' -D '$DIR/data' -U postgres -A trust >/dev/null"
run "'$BIN/pg_ctl' -D '$DIR/data' -o '-p 54329 -k $DIR' -l '$DIR/log' start -w >/dev/null"
run "'$BIN/psql' -h '$DIR' -p 54329 -U postgres -q -v ON_ERROR_STOP=1 -f '$(pwd)/supabase/tests/rls_test.sql'"
