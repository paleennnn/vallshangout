#!/usr/bin/env bash
# Uji SQL: menerapkan semua migrasi di Postgres biasa dengan kerangka Supabase minimal (shim.sql),
# lalu menjalankan skenario RLS dan RPC sebagai pengguna berbeda.
#
# Pakai:
#   ADMIN_URL=postgres://postgres:postgres@localhost:5432/postgres bash supabase/tests/run.sh
#
# ADMIN_URL harus superuser dan menunjuk database "postgres" (bukan yang berisi data penting):
# skrip ini membuat dan membuang database "vh_test" untuk tiap suite agar datanya selalu bersih.
# Butuh psql di PATH. Tidak butuh Docker atau akun Supabase.
set -uo pipefail

: "${ADMIN_URL:?Isi ADMIN_URL, mis. postgres://postgres:postgres@localhost:5432/postgres}"

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
export TEST_URL="${ADMIN_URL%/*}/vh_test"
export WORK; WORK="$(mktemp -d)"
export ENV_FILE="$WORK/env.sh"
trap 'rm -rf "$WORK"' EXIT

reset_db() {
  psql "$ADMIN_URL" -q -v ON_ERROR_STOP=1 -c "drop database if exists vh_test with (force)" -c "create database vh_test" || return 1
  psql "$TEST_URL" -q -v ON_ERROR_STOP=1 -f "$here/shim.sql" 2>&1 | grep -v "wal_level\|HINT" 
  for f in "$root"/supabase/migrations/*.sql; do
    psql "$TEST_URL" -q -v ON_ERROR_STOP=1 -f "$f" 2>&1 | grep -v NOTICE
    [ "${PIPESTATUS[0]}" -eq 0 ] || { echo "Migrasi gagal: $f"; return 1; }
  done
}

failed=0
for suite in assignments_rls bills_policy broadcast; do
  echo
  echo "##### $suite"
  reset_db || { failed=1; continue; }
  bash "$here/seed.sh" > /dev/null || { echo "Seed gagal"; failed=1; continue; }
  bash "$here/$suite.sh" || failed=1
done

psql "$ADMIN_URL" -q -c "drop database if exists vh_test with (force)" > /dev/null 2>&1
echo
[ "$failed" -eq 0 ] && echo "SEMUA SUITE SQL LOLOS" || echo "ADA SUITE SQL YANG GAGAL"
exit "$failed"
