-- Indeks untuk mempercepat dashboard, rekap, dan laporan. Tidak mengubah data; aman dijalankan ulang.
create index if not exists sales_day_idx on app.sales (app.day(created_at));
create index if not exists cash_entries_day_idx on app.cash_entries (app.day(created_at));
create index if not exists sale_items_product_idx on app.sale_items (product_id);
create index if not exists sale_payments_sale_idx on app.sale_payments (sale_id);
create index if not exists sale_payments_day_idx on app.sale_payments (app.day(created_at));
create index if not exists cash_entries_ref_idx on app.cash_entries (ref_id);
create index if not exists stock_movements_ref_idx on app.stock_movements (ref_id);
