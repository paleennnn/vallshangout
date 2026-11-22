#!/usr/bin/env bash
# Uji perilaku RLS bill_item_assignments. Tiap operasi dijalankan sebagai pengguna tertentu (peran authenticated).
. "$ENV_FILE"
sql() { psql "$TEST_URL" -q -tA -v ON_ERROR_STOP=1 2>&1 <<SQL
set role authenticated; set request.jwt.claim.sub = '$1';
$2
SQL
}
psql "$TEST_URL" -q -c 'truncate bill_item_assignments' 
pass=0; fail=0
expect() { # expect <nama> <ALLOWED|BLOCKED> <hasil>
  if [[ "$3" == "$2" ]]; then echo "PASS  $1 -> $2"; pass=$((pass+1)); else echo "FAIL  $1: harusnya $2, hasil $3"; fail=$((fail+1)); fi
}
ins() { local r; r=$(sql "$1" "insert into bill_item_assignments (hangout_id,item_id,participant_id,shares) values ('$HID','$2','$3',1) on conflict (item_id,participant_id) do update set shares = excluded.shares;"); [[ -z "$r" ]] && echo ALLOWED || echo BLOCKED; }
upd() { local r; r=$(sql "$1" "with u as (update bill_item_assignments set shares = 3 where item_id='$2' and participant_id='$3' returning 1) select count(*) from u;"); [[ "$r" == "1" ]] && echo ALLOWED || echo BLOCKED; }
del() { local r; r=$(sql "$1" "with d as (delete from bill_item_assignments where item_id='$2' and participant_id='$3' returning 1) select count(*) from d;"); [[ "$r" == "1" ]] && echo ALLOWED || echo BLOCKED; }
move() { local r; r=$(sql "$1" "with u as (update bill_item_assignments set participant_id='$4' where item_id='$2' and participant_id='$3' returning 1) select count(*) from u;"); [[ "$r" == "1" ]] && echo ALLOWED || echo BLOCKED; }
seed() { psql "$TEST_URL" -q -c "insert into bill_item_assignments (hangout_id,item_id,participant_id,shares) values ('$HID','$1','$2',1) on conflict do nothing"; }

expect "Budi menandai untuk dirinya sendiri"       ALLOWED "$(ins $B $ITEM1 $BUDI_P)"
expect "Budi menandai untuk teman tanpa akun"      ALLOWED "$(ins $B $ITEM1 $TAMU_P)"
expect "Host menandai untuk Siti"                  ALLOWED "$(ins $H $ITEM2 $SITI_P)"
expect "Host menandai untuk dirinya sendiri"       ALLOWED "$(ins $H $ITEM2 $HOST_P)"
expect "Budi menandai untuk Siti (akun lain)"      BLOCKED "$(ins $B $ITEM2 $SITI_P)"
expect "Budi menandai untuk host"                  BLOCKED "$(ins $B $ITEM1 $HOST_P)"
expect "Siti menandai untuk Budi"                  BLOCKED "$(ins $S $ITEM2 $BUDI_P)"
expect "Budi mengubah porsi Siti"                  BLOCKED "$(upd $B $ITEM2 $SITI_P)"
expect "Budi menghapus tanda Siti"                 BLOCKED "$(del $B $ITEM2 $SITI_P)"
expect "Budi memindahkan tandanya ke Siti"         BLOCKED "$(move $B $ITEM1 $BUDI_P $SITI_P)"
expect "Budi mengubah porsinya sendiri"            ALLOWED "$(upd $B $ITEM1 $BUDI_P)"
expect "Budi menghapus tanda teman tanpa akun"     ALLOWED "$(del $B $ITEM1 $TAMU_P)"
expect "Budi menghapus tanda miliknya sendiri"     ALLOWED "$(del $B $ITEM1 $BUDI_P)"
expect "Host menghapus tanda Siti"                 ALLOWED "$(del $H $ITEM2 $SITI_P)"
# Bill final: dikunci untuk semua, termasuk host dan pemilik tanda
seed $ITEM1 $BUDI_P
psql "$TEST_URL" -q -c "set session_replication_role = replica; update bills set status='final' where id='$BILL'"
expect "Pemilik tanda tidak bisa menghapus di bill final" BLOCKED "$(del $B $ITEM1 $BUDI_P)"
expect "Host tidak bisa menandai di bill final"            BLOCKED "$(ins $H $ITEM2 $HOST_P)"
psql "$TEST_URL" -q -c "set session_replication_role = replica; update bills set status='draft' where id='$BILL'"
echo "== $pass lolos, $fail gagal"; exit $fail
