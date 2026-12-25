-- Stok Unlimited. Aman untuk data lama: dua kolom baru bernilai false, isi data tidak diubah.
alter table app.products add column if not exists unlimited boolean not null default false;
-- pergerakan tetap dicatat (riwayat & laporan terjual), tetapi tidak mengubah angka stok
alter table app.stock_movements add column if not exists skip_stock boolean not null default false;

create or replace function app.mark_unlimited() returns trigger language plpgsql as $$
begin
  if new.type='penjualan' then
    new.skip_stock := coalesce((select unlimited from app.products where id=new.product_id),false);
  elsif new.type in ('retur','pembatalan') and new.ref_id is not null then
    -- mengikuti keadaan saat dijual, bukan pengaturan sekarang
    new.skip_stock := coalesce((select bool_and(skip_stock) from app.stock_movements where ref_id=new.ref_id and product_id=new.product_id and type='penjualan'),false);
  end if;
  return new;
end $$;
drop trigger if exists t_stock_unlimited on app.stock_movements;
create trigger t_stock_unlimited before insert on app.stock_movements for each row execute function app.mark_unlimited();

create or replace function app.apply_stock() returns trigger language plpgsql as $$
begin
  if new.skip_stock then return new; end if;
  insert into app.product_stock(product_id, qty) values(new.product_id, new.qty)
  on conflict (product_id) do update set qty = app.product_stock.qty + excluded.qty;
  return new;
end $$;
revoke all on function app.mark_unlimited(), app.apply_stock() from public;
