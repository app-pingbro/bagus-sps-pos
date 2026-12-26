-- LANGKAH 1. Hanya MEMBACA. Tidak mengubah apa pun. Hasilnya = perkiraan yang akan dihapus.
select kelompok, nama, jumlah from (
  select 1 urut, case when tablename = any(array['wa_queue','sale_item_costs','sale_items','sale_payments','sale_returns','sales','purchase_items','purchase_payments','purchases','stock_movements','stock_opnames','cash_entries','cash_audits','approvals','sync_reviews','requests','audit_logs']) then 'DIHAPUS' when tablename = any(array['profiles','settings','devices','categories','products','product_groups','product_units','price_history','product_costs','product_stock','customers','suppliers','accounts','expense_categories','wa_config']) then 'dipertahankan' else 'TIDAK DIKENAL' end kelompok,
    tablename::text nama,
    (xpath('/row/c/text()', query_to_xml(format('select count(*) c from app.%I', tablename), false, true, '')))[1]::text::bigint jumlah
  from pg_tables where schemaname = 'app'
  union all select 2, 'CEK: saldo kas yang akan menjadi 0', a.name, coalesce(sum(c.amount),0)::bigint from app.accounts a left join app.cash_entries c on c.account_id = a.id group by a.name
  union all select 3, 'CEK: modal pernah dihitung dari pembelian', p.name, round(k.avg_cost)::bigint from app.products p join app.product_costs k on k.product_id = p.id
    where p.id in (select product_id from app.purchase_items)
  union all select 4, 'CEK: pelanggan yang tetap ada', name, null from app.customers
  union all select 5, 'CEK: produk yang tetap ada (angka = stok)', p.name, round(coalesce(s.qty,0))::bigint from app.products p left join app.product_stock s on s.product_id = p.id
  union all select 6, 'CEK: file bukti transfer di Storage', 'proofs', count(*) from storage.objects where bucket_id = 'proofs'
) x order by urut, kelompok, nama;
