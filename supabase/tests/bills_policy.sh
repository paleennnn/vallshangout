#!/usr/bin/env bash
# Uji RLS bills / bill_items / finalize_bill. Tiap operasi dijalankan sebagai pengguna tertentu.
. "$ENV_FILE"
O=00000000-0000-0000-0000-000000000009   # bukan anggota hangout mana pun
psql "$TEST_URL" -q -c "insert into auth.users (id) values ('$O') on conflict do nothing" >/dev/null
SU() { psql "$TEST_URL" -q -tA -v ON_ERROR_STOP=1 2>&1 <<SQL
$1
SQL
}
as() { psql "$TEST_URL" -q -tA -v ON_ERROR_STOP=1 2>&1 <<SQL
set role authenticated; set request.jwt.claim.sub = '$1';
$2
SQL
}
# tagihan tambahan: dibayar Budi (akun) dan dibayar Tamu (tanpa akun)
BILL_B=$(SU "insert into bills (hangout_id,title,paid_by) values ('$HID','Kopi','$BUDI_P') returning id;" | head -1)
BILL_T=$(SU "insert into bills (hangout_id,title,paid_by) values ('$HID','Es krim','$TAMU_P') returning id;" | head -1)
IT_B=$(SU "insert into bill_items (hangout_id,bill_id,name,unit_price) values ('$HID','$BILL_B','Latte',25000) returning id;" | head -1)
IT_T=$(SU "insert into bill_items (hangout_id,bill_id,name,unit_price) values ('$HID','$BILL_T','Cone',15000) returning id;" | head -1)
SHARES() { SU "select jsonb_build_array(jsonb_build_object('participant_id','$HOST_P','subtotal',i.s,'service_amount',b.service_amount,'tax_amount',b.tax_amount,'discount_amount',b.discount_amount,'rounding_amount',b.rounding_amount,'total',i.s+b.service_amount+b.tax_amount-b.discount_amount+b.rounding_amount)) from bills b, lateral (select coalesce(sum(unit_price*qty),0) s from bill_items where bill_id=b.id) i where b.id='$1'" | head -1; }

pass=0; fail=0
expect() { if [[ "$3" == "$2" ]]; then echo "PASS  $1 -> $2"; pass=$((pass+1)); else echo "FAIL  $1: harusnya $2, hasil $3"; fail=$((fail+1)); fi; }
cnt() { [[ "$(echo "$1" | head -1)" == "1" ]] && echo ALLOWED || echo BLOCKED; }       # baris terpengaruh
noerr() { [[ -z "$1" ]] && echo ALLOWED || echo BLOCKED; }                              # tanpa galat
upd_bill() { cnt "$(as $1 "with u as (update bills set $3 where id='$2' returning 1) select count(*) from u;")"; }
upd_item() { cnt "$(as $1 "with u as (update bill_items set unit_price = 99000 where id='$2' returning 1) select count(*) from u;")"; }
del_item() { cnt "$(as $1 "with d as (delete from bill_items where id='$2' returning 1) select count(*) from d;")"; }
del_bill() { cnt "$(as $1 "with d as (delete from bills where id='$2' returning 1) select count(*) from d;")"; }
fin() { noerr "$(as $1 "select public.finalize_bill('$2', '$(SHARES $2)'::jsonb);")"; }
reset_final() { SU "set session_replication_role = replica; update bills set status='draft' where id='$1'; delete from bill_shares where bill_id='$1';" >/dev/null; }

echo "--- anggota biasa (Siti) pada tagihan yang dibayar host"
expect "ubah service"                         BLOCKED "$(upd_bill $S $BILL "service_amount = 999999")"
expect "alihkan pembayar ke dirinya"          BLOCKED "$(upd_bill $S $BILL "paid_by = '$SITI_P'")"
expect "hapus tagihan draft"                  BLOCKED "$(del_bill $S $BILL)"
expect "ubah harga menu"                      BLOCKED "$(upd_item $S $ITEM1)"
expect "hapus menu"                           BLOCKED "$(del_item $S $ITEM1)"
expect "finalisasi dengan pembagian sembarang" BLOCKED "$(fin $S $BILL)"
expect "tambah menu yang terlewat"            ALLOWED "$(noerr "$(as $S "insert into bill_items (hangout_id,bill_id,name,unit_price) values ('$HID','$BILL','Es teh',8000);")")"
expect "buat tagihan baru (pembayar dirinya)" ALLOWED "$(noerr "$(as $S "insert into bills (hangout_id,title,paid_by) values ('$HID','Parkir','$SITI_P');")")"
expect "buat tagihan baru berstatus final"     BLOCKED "$(noerr "$(as $S "insert into bills (hangout_id,title,paid_by,status) values ('$HID','Palsu','$SITI_P','final');")")"

echo "--- host pada tagihan yang dibayar host"
expect "ubah service"                         ALLOWED "$(upd_bill $H $BILL "service_amount = 4000, tax_amount = 8400")"
expect "ubah harga menu"                      ALLOWED "$(upd_item $H $ITEM1)"
SU "update bill_items set unit_price = 50000 where id='$ITEM1'" >/dev/null
expect "alihkan pembayar ke Budi"             ALLOWED "$(upd_bill $H $BILL "paid_by = '$BUDI_P'")"
SU "update bills set paid_by='$HOST_P' where id='$BILL'" >/dev/null
expect "finalisasi"                           ALLOWED "$(fin $H $BILL)"
expect "hapus tagihan final"                  BLOCKED "$(del_bill $H $BILL)"
expect "buka kembali ke draft"                ALLOWED "$(upd_bill $H $BILL "status = 'draft'")"
THROW=$(SU "insert into bills (hangout_id,title,paid_by) values ('$HID','Sementara','$HOST_P') returning id;" | head -1)
expect "hapus tagihan draft"                  ALLOWED "$(del_bill $H $THROW)"

echo "--- yang membayar (Budi, akun) pada tagihannya sendiri"
expect "ubah service"                         ALLOWED "$(upd_bill $B $BILL_B "service_amount = 1000")"
expect "alihkan pembayar ke Siti"             BLOCKED "$(upd_bill $B $BILL_B "paid_by = '$SITI_P'")"
expect "hapus menu"                           ALLOWED "$(del_item $B $IT_B)"
SU "insert into bill_items (id,hangout_id,bill_id,name,unit_price) values ('$IT_B','$HID','$BILL_B','Latte',25000)" >/dev/null
expect "Siti (bukan pembayar) ubah service"   BLOCKED "$(upd_bill $S $BILL_B "service_amount = 5")"
expect "finalisasi"                           ALLOWED "$(fin $B $BILL_B)"

echo "--- pembayar teman tanpa akun (Tamu): anggota mana pun boleh mengelola"
expect "Siti ubah service"                    ALLOWED "$(upd_bill $S $BILL_T "service_amount = 500")"
expect "Siti ubah harga menu"                 ALLOWED "$(upd_item $S $IT_T)"
expect "Siti finalisasi"                      ALLOWED "$(fin $S $BILL_T)"

echo "--- bukan anggota hangout"
expect "melihat tagihan"                      BLOCKED "$([[ "$(as $O "select count(*) from bills;")" == "0" ]] && echo BLOCKED || echo ALLOWED)"
expect "membuat tagihan"                      BLOCKED "$(noerr "$(as $O "insert into bills (hangout_id,title,paid_by) values ('$HID','x','$HOST_P');")")"
expect "finalisasi"                           BLOCKED "$(fin $O $BILL_B)"
echo "== $pass lolos, $fail gagal"; exit $fail
