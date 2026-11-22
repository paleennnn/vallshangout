#!/usr/bin/env bash
# Dijalankan oleh run.sh (TEST_URL dan ENV_FILE sudah diatur).
# Data awal: host + Budi + Siti (akun) + Tamu (tanpa akun); satu tagihan draft dengan 2 menu
H=00000000-0000-0000-0000-000000000001; B=00000000-0000-0000-0000-000000000002; S=00000000-0000-0000-0000-000000000003
psql "$TEST_URL" -q <<SQL
truncate auth.users cascade;
insert into auth.users (id) values ('$H'), ('$B'), ('$S');
SQL
as() { # as <uuid> <sql>
  psql "$TEST_URL" -q -tA -v ON_ERROR_STOP=1 <<SQL
set role authenticated; set request.jwt.claim.sub = '$1';
$2
SQL
}
CODE=$(as $H "insert into hangouts (title) values ('Malming') returning invite_code;" | head -1)
as $B "select 1 from join_hangout('$CODE', 'Budi');" >/dev/null
as $S "select 1 from join_hangout('$CODE', 'Siti');" >/dev/null
HID=$(psql "$TEST_URL" -tA -c "select id from hangouts limit 1")
as $H "insert into hangout_participants (hangout_id, name) values ('$HID', 'Tamu');" >/dev/null
pid() { psql "$TEST_URL" -tA -c "select id from hangout_participants where name = '$1'"; }
HOST_P=$(psql "$TEST_URL" -tA -c "select id from hangout_participants where user_id = '$H'")
BILL=$(as $H "insert into bills (hangout_id, title, paid_by) values ('$HID','Makan','$HOST_P') returning id;" | head -1)
as $H "insert into bill_items (hangout_id, bill_id, name, unit_price, qty) values ('$HID','$BILL','Steak',50000,1), ('$HID','$BILL','Nasi',30000,1);" >/dev/null
cat > "$ENV_FILE" <<ENV
H=$H; B=$B; S=$S; HID=$HID; BILL=$BILL; HOST_P=$HOST_P
BUDI_P=$(pid Budi); SITI_P=$(pid Siti); TAMU_P=$(pid Tamu)
ITEM1=$(psql "$TEST_URL" -tA -c "select id from bill_items where name='Steak'")
ITEM2=$(psql "$TEST_URL" -tA -c "select id from bill_items where name='Nasi'")
ENV
