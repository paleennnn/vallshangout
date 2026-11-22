#!/usr/bin/env bash
. "$ENV_FILE"
SU() { psql "$TEST_URL" -q -tA -v ON_ERROR_STOP=1 2>&1 <<SQL
$1
SQL
}
AS() { # AS <role> <uid|-> <sql>
  psql "$TEST_URL" -q -tA -v ON_ERROR_STOP=1 2>&1 <<SQL
set role $1; $( [[ "$2" != "-" ]] && echo "set request.jwt.claim.sub = '$2';" )
$3
SQL
}
pass=0; fail=0
expect() { if [[ "$3" == "$2" ]]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1: harusnya [$2], hasil [$3]"; fail=$((fail+1)); fi; }
denied() { [[ "$1" == *"permission denied"* ]] && echo DENIED || echo "TIDAK DITOLAK: $1" | head -1; }

# --- data: Siti dibuat tidak aktif (40 hari lalu), Budi dan host aktif
SU "set session_replication_role = replica;
update profiles set created_at = now() - interval '40 days' where id = '$S';
update hangout_participants set created_at = now() - interval '40 days' where user_id = '$S';
update profiles set created_at = now() - interval '40 days' where id in ('$B');
update hangouts set updated_at = now() - interval '35 days';
update bills set updated_at = now() - interval '35 days';
update hangout_participants set created_at = now() - interval '2 days' where user_id = '$B';
insert into push_subscriptions (user_id, endpoint, p256dh, auth, announcements) values
 ('$H', 'https://push/a-host', 'k', 'a', true),
 ('$B', 'https://push/b-budi-hp', 'k', 'a', true),
 ('$B', 'https://push/c-budi-tablet', 'k', 'a', true),
 ('$S', 'https://push/d-siti', 'k', 'a', true),
 ('$S', 'https://push/e-siti-mati', 'k', 'a', false);" >/dev/null

echo "--- aktivitas terakhir"
expect "Siti (semua aktivitas > 35 hari) tidak aktif lebih dari 14 hari" "t" "$(SU "select private.last_activity('$S') < now() - interval '14 days';")"
expect "Budi (ikut hangout 2 hari lalu) aktif" "t" "$(SU "select private.last_activity('$B') > now() - interval '14 days';")"
expect "Host (akun baru dibuat) aktif" "t" "$(SU "select private.last_activity('$H') > now() - interval '14 days';")"

echo "--- hitung audiens (service_role)"
expect "semua: 4 perangkat (yang saklarnya mati tidak dihitung), 3 pengguna" "4|3" "$(AS service_role - "select devices || '|' || users from public.broadcast_audience_count('all', null);")"
expect "tidak aktif 14 hari: hanya perangkat Siti yang hidup" "1|1" "$(AS service_role - "select devices || '|' || users from public.broadcast_audience_count('inactive', 14);")"
expect "tidak aktif 60 hari: kosong" "0|0" "$(AS service_role - "select devices || '|' || users from public.broadcast_audience_count('inactive', 60);")"
expect "audiens tidak dikenal ditolak" "ditolak" "$([[ "$(AS service_role - "select * from public.broadcast_audience_count('semua', null);")" == *"audiens tidak dikenal"* ]] && echo ditolak)"
expect "tidak aktif tanpa jumlah hari ditolak" "ditolak" "$([[ "$(AS service_role - "select * from public.broadcast_audience_count('inactive', null);")" == *"wajib diisi"* ]] && echo ditolak)"

echo "--- hak akses"
for role in anon authenticated; do
  uid=$([[ $role == authenticated ]] && echo "$H" || echo "-")
  expect "$role tidak bisa menghitung audiens"      DENIED "$(denied "$(AS $role $uid "select * from public.broadcast_audience_count('all', null);")")"
  expect "$role tidak bisa mengambil batch"         DENIED "$(denied "$(AS $role $uid "select * from public.claim_campaign_batch(gen_random_uuid(), 10);")")"
  expect "$role tidak bisa menambah progres"        DENIED "$(denied "$(AS $role $uid "select * from public.campaign_progress(gen_random_uuid(), 1, 0, 0);")")"
  expect "$role tidak bisa membaca push_campaigns"  DENIED "$(denied "$(AS $role $uid "select count(*) from public.push_campaigns;")")"
  expect "$role tidak bisa menulis push_campaigns"  DENIED "$(denied "$(AS $role $uid "insert into public.push_campaigns (title, body, audience) values ('x','y','all');")")"
  expect "$role tidak bisa membaca admin_login_failures" DENIED "$(denied "$(AS $role $uid "select count(*) from public.admin_login_failures;")")"
  expect "$role tidak bisa memanggil private.last_activity" DENIED "$(denied "$(AS $role $uid "select private.last_activity('$H');")")"
done

echo "--- batasan data kampanye"
expect "judul 61 karakter ditolak" "ditolak" "$([[ "$(SU "insert into push_campaigns (title, body, audience) values ('$(printf 'x%.0s' {1..61})','y','all');")" == *"violates check"* ]] && echo ditolak)"
expect "isi 141 karakter ditolak" "ditolak" "$([[ "$(SU "insert into push_campaigns (title, body, audience) values ('t','$(printf 'x%.0s' {1..141})','all');")" == *"violates check"* ]] && echo ditolak)"
expect "url ke situs lain (//evil.example) ditolak" "ditolak" "$([[ "$(SU "insert into push_campaigns (title, body, audience, url) values ('t','b','all','//evil.example');")" == *"violates check"* ]] && echo ditolak)"
expect "url bukan jalur internal ditolak" "ditolak" "$([[ "$(SU "insert into push_campaigns (title, body, audience, url) values ('t','b','all','https://evil.example');")" == *"violates check"* ]] && echo ditolak)"
expect "audiens inactive tanpa hari ditolak" "ditolak" "$([[ "$(SU "insert into push_campaigns (title, body, audience) values ('t','b','inactive');")" == *"violates check"* ]] && echo ditolak)"
expect "audiens all dengan hari ditolak" "ditolak" "$([[ "$(SU "insert into push_campaigns (title, body, audience, inactive_days) values ('t','b','all',14);")" == *"violates check"* ]] && echo ditolak)"

echo "--- pengambilan batch"
CID=$(SU "insert into push_campaigns (title, body, audience, recipients) values ('Halo','Yuk nongkrong','all',4) returning id;" | head -1)
b1=$(AS service_role - "select string_agg(endpoint, ',' order by endpoint) from public.claim_campaign_batch('$CID', 3);")
expect "batch 1 (limit 3) berurutan menurut endpoint" "https://push/a-host,https://push/b-budi-hp,https://push/c-budi-tablet" "$b1"
expect "setelah batch penuh kampanye masih berjalan" "sending" "$(SU "select status from push_campaigns where id='$CID';")"
b2=$(AS service_role - "select string_agg(endpoint, ',' order by endpoint) from public.claim_campaign_batch('$CID', 3);")
expect "batch 2 melanjutkan dan hanya sisanya (tanpa yang saklarnya mati)" "https://push/d-siti" "$b2"
expect "batch terakhir menandai selesai" "done" "$(SU "select status from push_campaigns where id='$CID';")"
expect "waktu selesai terisi" "t" "$(SU "select finished_at is not null from push_campaigns where id='$CID';")"
expect "setelah selesai, batch kosong" "0" "$(AS service_role - "select count(*) from public.claim_campaign_batch('$CID', 3);")"
expect "kampanye tidak dikenal menghasilkan kosong" "0" "$(AS service_role - "select count(*) from public.claim_campaign_batch(gen_random_uuid(), 3);")"

CID2=$(SU "insert into push_campaigns (title, body, audience, inactive_days) values ('Kangen','Udah lama','inactive',14) returning id;" | head -1)
expect "audiens tidak aktif: hanya perangkat Siti" "https://push/d-siti" "$(AS service_role - "select string_agg(endpoint, ',') from public.claim_campaign_batch('$CID2', 100);")"
expect "dan kampanye itu selesai di batch pertama" "done" "$(SU "select status from push_campaigns where id='$CID2';")"

echo "--- tidak ada penerima ganda saat dua permintaan serentak"
CID3=$(SU "insert into push_campaigns (title, body, audience) values ('Serentak','tes','all') returning id;" | head -1)
( psql "$TEST_URL" -q -tA > "$WORK/par1.txt" 2>&1 <<SQL
begin; set local role service_role;
select endpoint from public.claim_campaign_batch('$CID3', 2);
select pg_sleep(2);
commit;
SQL
) &
sleep 0.7
AS service_role - "select endpoint from public.claim_campaign_batch('$CID3', 2);" > $WORK/par2.txt 2>&1
wait
p1=$(grep -c "https://push" $WORK/par1.txt); p2=$(grep -c "https://push" $WORK/par2.txt)
dup=$(cat $WORK/par1.txt $WORK/par2.txt | grep "https://push" | sort | uniq -d | wc -l)
expect "dua permintaan serentak mendapat 2 + 2 perangkat" "2|2" "$p1|$p2"
expect "dan tidak ada perangkat yang sama di keduanya" "0" "$dup"

echo "--- progres"
expect "progres menambah, bukan menimpa" "5|1|2" "$(AS service_role - "select sent||'|'||failed||'|'||removed from public.campaign_progress('$CID', 3, 1, 0);" | head -1 >/dev/null; AS service_role - "select sent||'|'||failed||'|'||removed from public.campaign_progress('$CID', 2, 0, 2);" | head -1)"
expect "angka negatif dianggap nol" "5|1|2" "$(AS service_role - "select sent||'|'||failed||'|'||removed from public.campaign_progress('$CID', -9, -9, -9);" | head -1)"

echo "--- saklar pengumuman milik sendiri"
expect "pemilik boleh mematikan saklar perangkatnya" "1" "$(AS authenticated $B "with u as (update push_subscriptions set announcements = false where endpoint = 'https://push/b-budi-hp' returning 1) select count(*) from u;")"
expect "dan perangkat itu keluar dari audiens (Budi masih punya tablet, jadi 3 perangkat dan 3 pengguna)" "3|3" "$(AS service_role - "select devices||'|'||users from public.broadcast_audience_count('all', null);")"
expect "pengguna lain tidak bisa mengubah saklar milik orang lain" "0" "$(AS authenticated $S "with u as (update push_subscriptions set announcements = false where endpoint = 'https://push/a-host' returning 1) select count(*) from u;")"
expect "pengguna tidak bisa membaca langganan orang lain" "0" "$(AS authenticated $S "select count(*) from push_subscriptions where user_id = '$H';")"
echo "== $pass lolos, $fail gagal"; exit $fail
