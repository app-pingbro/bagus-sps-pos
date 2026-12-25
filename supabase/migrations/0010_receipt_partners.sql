-- Logo & template struk, serta arsip mitra/pelanggan. Aman dijalankan berulang; data lama tidak diubah.
alter table app.settings add column if not exists logo text;
alter table app.settings add column if not exists receipt jsonb not null default '{}';
alter table app.customers add column if not exists archived boolean not null default false;
alter table app.suppliers add column if not exists archived boolean not null default false;

create or replace function app.w_receipt_settings(d jsonb) returns jsonb language plpgsql as $$
begin
  perform app.need('owner');
  if coalesce(trim(d->>'store_name'),'')='' then raise exception 'Nama usaha wajib diisi'; end if;
  if d->>'logo' is not null and (d->>'logo' not like 'data:image/png;base64,%' or length(d->>'logo') > 600000) then raise exception 'Logo tidak valid atau terlalu besar'; end if;
  update app.settings set store_name=trim(d->>'store_name'), tagline=coalesce(d->>'tagline',''), address=coalesce(d->>'address',''),
    phone=coalesce(d->>'phone',''), footer=coalesce(d->>'footer',''), paper_mm=case when (d->>'paper_mm')::int=58 then 58 else 80 end,
    logo=d->>'logo', receipt=coalesce(d->'receipt','{}'::jsonb) where id=1;
  perform app.log('pengaturan','Pengaturan struk & printer diubah', (d - 'logo'));
  return '{"ok":true}';
end $$;

-- Hapus mitra: benar-benar dihapus bila belum dipakai, diarsipkan bila sudah punya transaksi.
create or replace function app.w_partner_state(d jsonb) returns jsonb language plpgsql as $$
declare i uuid := (d->>'id')::uuid; sup boolean := d->>'type'='supplier'; gone boolean := false;
begin
  perform app.need('owner','admin');
  if d->>'op'='restore' then
    if sup then update app.suppliers set archived=false where id=i; else update app.customers set archived=false where id=i; end if;
    return '{"ok":true}';
  end if;
  begin
    if sup then delete from app.suppliers where id=i; else delete from app.customers where id=i; end if;
    gone := true;
  exception when foreign_key_violation then
    if sup then update app.suppliers set archived=true where id=i; else update app.customers set archived=true where id=i; end if;
  end;
  perform app.log('mitra', case when gone then 'Data dihapus' else 'Data diarsipkan' end, d);
  return jsonb_build_object('ok',true,'archived',not gone);
end $$;
