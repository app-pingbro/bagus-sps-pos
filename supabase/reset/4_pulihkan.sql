-- DARURAT SAJA: mengembalikan data dari backup. Hanya bisa bila belum ada transaksi asli setelah reset.
do $$
declare t text; urut text[] := array['sales','sale_items','sale_item_costs','sale_payments','sale_returns','purchases','purchase_items','purchase_payments','stock_movements','stock_opnames','cash_entries','cash_audits','approvals','sync_reviews','requests','audit_logs','wa_queue'];
begin
  if to_regclass('backup_reset.sales') is null then raise exception 'Backup tidak ditemukan'; end if;
  if exists(select 1 from app.sales) or exists(select 1 from app.purchases) or exists(select 1 from app.cash_entries)
     or exists(select 1 from app.stock_movements where note <> 'Stok awal setelah reset data uji') then
    raise exception 'Sudah ada data baru setelah reset. Pemulihan dibatalkan agar data asli tidak tercampur.';
  end if;
  foreach t in array urut loop
    if to_regclass('app.' || t) is not null then execute format('alter table app.%I disable trigger user', t); end if;
  end loop;
  delete from app.stock_movements;
  foreach t in array urut loop
    if to_regclass('app.' || t) is null or to_regclass('backup_reset.' || t) is null then continue; end if;
    execute format('insert into app.%I %s select * from backup_reset.%I on conflict do nothing', t,
      case when t in ('audit_logs','stock_movements') then 'overriding system value' else '' end, t);
  end loop;
  update app.product_stock s set qty = b.qty from backup_reset.product_stock b where b.product_id = s.product_id;
  foreach t in array urut loop
    if to_regclass('app.' || t) is not null then execute format('alter table app.%I enable trigger user', t); end if;
  end loop;
end $$;
