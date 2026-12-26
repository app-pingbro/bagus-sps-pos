-- LANGKAH 2. Backup SEMUA tabel aplikasi ke skema terpisah "backup_reset" (tidak bisa diakses dari aplikasi).
-- Gagal bila backup sudah pernah dibuat, supaya backup lama tidak tertimpa.
-- Setelah Run: klik Export / Download CSV pada hasilnya dan simpan file itu di komputer (rahasia, berisi data usaha).
create schema backup_reset;
revoke all on schema backup_reset from public;
create table backup_reset._unduh(data jsonb);
do $$ declare t text; j jsonb; semua jsonb := '{}'; begin
  for t in select tablename from pg_tables where schemaname = 'app' order by 1 loop
    execute format('create table backup_reset.%I as table app.%I', t, t);
    execute format('select coalesce(jsonb_agg(to_jsonb(x) - ''cron_key''), ''[]'') from app.%I x', t) into j;
    semua := semua || jsonb_build_object(t, j);
  end loop;
  insert into backup_reset._unduh values (semua);
end $$;
select data::text as backup_json from backup_reset._unduh;
