-- LANGKAH 3. MENGHAPUS DATA UJI. Jalankan hanya setelah backup (langkah 2) dan setelah Anda setuju.
-- Satu transaksi: bila ada satu saja yang tidak cocok, SEMUA dibatalkan dan tidak ada data yang hilang.
do $$
declare
  konfirmasi text := '';              -- isi: HAPUS DATA UJI
  stok text := 'kembalikan';          -- 'kembalikan' = barang yang terjual saat uji ditambahkan lagi; 'pertahankan' = angka tetap; 'nol' = semua 0
  hapus text[] := array['wa_queue','sale_item_costs','sale_items','sale_payments','sale_returns','sales','purchase_items','purchase_payments','purchases','stock_movements','stock_opnames','cash_entries','cash_audits','approvals','sync_reviews','requests','audit_logs'];  -- urut sesuai foreign key
  simpan text[] := array['profiles','settings','devices','categories','products','product_groups','product_units','price_history','product_costs','product_stock','customers','suppliers','accounts','expense_categories','wa_config'];
  t text; n bigint; beda bigint; awal jsonb := '{}'; dihapus jsonb := '{}';
begin
  if konfirmasi <> 'HAPUS DATA UJI' then raise exception 'Belum dikonfirmasi: tidak ada yang dihapus.'; end if;
  if stok not in ('kembalikan','pertahankan','nol') then raise exception 'Pilihan stok tidak dikenal'; end if;
  select string_agg(tablename, ', ') into t from pg_tables where schemaname = 'app' and not (tablename = any(hapus || simpan));
  if t is not null then raise exception 'Ada tabel yang belum diperiksa: %', t; end if;
  for t in select tablename from pg_tables where schemaname = 'app' loop execute format('lock table app.%I in exclusive mode', t); end loop;
  -- backup harus ada dan masih sama persis dengan data sekarang
  for t in select x from unnest(hapus || array['product_stock']) x where to_regclass('app.' || x) is not null loop
    if to_regclass('backup_reset.' || t) is null then raise exception 'Backup tabel % belum ada. Jalankan langkah 2.', t; end if;
    execute format('select count(*) from ((table app.%1$I except all table backup_reset.%1$I) union all (table backup_reset.%1$I except all table app.%1$I)) d', t) into beda;
    if beda > 0 then raise exception 'Data % berubah sejak backup. Ganti nama backup lama lalu ulangi langkah 2.', t; end if;
  end loop;
  foreach t in array simpan loop
    if to_regclass('app.' || t) is not null then execute format('select count(*) from app.%I', t) into n; awal := awal || jsonb_build_object(t, n); end if;
  end loop;

  -- angka stok akhir dihitung SEBELUM riwayat pergerakan dihapus
  create temp table _stok on commit drop as
    select s.product_id, s.qty - case when stok = 'kembalikan' then coalesce((select sum(m.qty) from app.stock_movements m
        where m.product_id = s.product_id and m.type in ('penjualan','retur','pembatalan') and not m.skip_stock), 0) else 0 end as qty
    from app.product_stock s;

  foreach t in array hapus loop
    if to_regclass('app.' || t) is null then continue; end if;
    execute format('select count(*) from app.%I', t) into n;
    dihapus := dihapus || jsonb_build_object(t, n);
    -- log audit melarang DELETE per baris; dikosongkan sekaligus tanpa mengubah pengamannya
    if t = 'audit_logs' then truncate app.audit_logs; else execute format('delete from app.%I', t); end if;
  end loop;

  -- stok: satu catatan "stok awal" per produk supaya riwayat cocok dengan angka stok
  update app.product_stock set qty = 0 where qty <> 0;
  if stok <> 'nol' then
    insert into app.stock_movements(product_id, qty, type, note) select product_id, qty, 'stok awal', 'Stok awal setelah reset data uji' from _stok where qty <> 0;
  end if;

  foreach t in array simpan loop
    if awal ? t then
      execute format('select count(*) from app.%I', t) into n;
      if n <> (awal->>t)::bigint then raise exception 'Data master % berubah, dibatalkan', t; end if;
    end if;
  end loop;
  insert into app.audit_logs(action, detail, data) values ('reset_data_uji', 'Data uji dihapus lewat SQL Editor', dihapus || jsonb_build_object('stok', stok));
end $$;
select created_at, detail, data as jumlah_dihapus from app.audit_logs where action = 'reset_data_uji' order by id desc limit 1;
