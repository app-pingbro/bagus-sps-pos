-- Kategori produk: tambah, ubah nama, dan hapus. Aman untuk data lama; produk tidak pernah ikut terhapus.
create or replace function app.w_category(d jsonb) returns jsonb language plpgsql as $$
declare i uuid := (d->>'id')::uuid; n text := regexp_replace(trim(coalesce(d->>'name','')), '\s+', ' ', 'g'); old text; used int;
begin
  if coalesce(d->>'op','add') = 'delete' then
    select name into old from app.categories where id=i for update;
    if old is null then raise exception 'Kategori sudah tidak ada'; end if;
    update app.products set category_id=null where category_id=i;
    get diagnostics used = row_count;
    delete from app.categories where id=i;
    perform app.log('kategori','Kategori dihapus: '||old||' ('||used||' produk menjadi tanpa kategori)', d);
    return jsonb_build_object('ok',true,'products',used);
  end if;
  if n='' then raise exception 'Nama kategori wajib diisi'; end if;
  if length(n)>40 then raise exception 'Nama kategori maksimal 40 karakter'; end if;
  if d->>'op' = 'rename' then
    select name into old from app.categories where id=i for update;
    if old is null then raise exception 'Kategori sudah tidak ada'; end if;
    if exists(select 1 from app.categories where lower(name)=lower(n) and id<>i) then raise exception 'Nama kategori sudah dipakai'; end if;
    update app.categories set name=n where id=i;
    perform app.log('kategori','Kategori diubah: '||old||' menjadi '||n, d);
    return '{"ok":true}';
  end if;
  if exists(select 1 from app.categories where lower(name)=lower(n)) then raise exception 'Nama kategori sudah dipakai'; end if;
  insert into app.categories(name) values(n);
  return '{"ok":true}';
end $$;
revoke all on function app.w_category(jsonb) from public;

create or replace function app.dispatch(act text, d jsonb) returns jsonb language plpgsql as $$
declare p app.profiles; st app.settings; rv app.sync_reviews; res jsonb;
begin
  if act='review' then -- antrean yang ditolak server (termasuk akun yang sudah nonaktif) tidak boleh hilang
    if not exists(select 1 from app.profiles where id=auth.uid()) then raise exception 'AUTH: Akun tidak terdaftar'; end if;
    insert into app.sync_reviews(id,user_id,payload,reason) values((d->'sale'->>'id')::uuid,auth.uid(),d->'sale',d->>'reason') on conflict(id) do nothing;
    return jsonb_build_object('ok',true);
  end if;
  p := app.me(); select * into st from app.settings;
  case act
    when 'sale' then return app.w_sale(d);
    when 'sale_approval' then return app.w_sale_approval(d);
    when 'partner' then
      if d->>'type'='supplier' then perform app.need('owner','admin'); end if; return app.w_partner(d);
    when 'partner_state' then return app.w_partner_state(d);
    when 'receipt_settings' then return app.w_receipt_settings(d);
    when 'void' then
      if p.role='owner' then return app.w_void(d); end if;
      if p.role='cashier' and not exists(select 1 from app.sales where id=(d->>'sale_id')::uuid and cashier_id=p.id) then raise exception 'AKSES: Bukan transaksi Anda'; end if;
      return app.ask(act,d);
    when 'return' then
      if p.role='owner' then return app.w_return(d); end if;
      if p.role='cashier' and not exists(select 1 from app.sales where id=(d->>'sale_id')::uuid and cashier_id=p.id) then raise exception 'AKSES: Bukan transaksi Anda'; end if;
      return app.ask(act,d);
    when 'cash' then
      if d->>'kind'='expense' then
        if p.role='cashier' and (d->>'amount')::bigint > st.cashier_expense_limit then return app.ask(act,d); end if;
      elsif d->>'kind'='adjustment' then
        perform app.need('owner','admin'); if p.role<>'owner' then return app.ask(act,d); end if;
      else perform app.need('owner'); end if;
      return app.w_cash(d);
    when 'settle' then
      if d->>'kind'='hutang' then perform app.need('owner','admin'); end if;
      if p.role='cashier' and not exists(select 1 from app.sales where id=(d->>'ref_id')::uuid and cashier_id=p.id) then raise exception 'AKSES: Bukan transaksi Anda'; end if;
      return app.w_settle(d);
    when 'product' then perform app.need('owner','admin'); return app.w_product(d);
    when 'product_group' then perform app.need('owner','admin'); return app.w_product_group(d);
    when 'product_state' then perform app.need('owner','admin'); return app.w_product_state(d);
    when 'product_import' then perform app.need('owner','admin'); return app.w_product_import(d);
    when 'category' then perform app.need('owner','admin'); return app.w_category(d);
    when 'purchase' then perform app.need('owner','admin'); return app.w_purchase(d);
    when 'stock' then perform app.need('owner','admin'); return app.w_stock(d);
    when 'audit' then perform app.need('owner','admin'); return app.w_audit(d);
    when 'decide' then perform app.need('owner'); return app.w_decide(d);
    when 'resolve_review' then perform app.need('owner');
      select * into rv from app.sync_reviews where id=(d->>'id')::uuid and status='open' for update;
      if rv.id is null then raise exception 'Data sudah diproses'; end if;
      if (d->>'accept')::boolean then
        res := app.w_sale(rv.payload);
        update app.sales set cashier_id=rv.user_id where id=rv.id;
      end if;
      update app.sync_reviews set status=case when (d->>'accept')::boolean then 'accepted' else 'ignored' end where id=rv.id;
      perform app.log('tinjau_sinkron', coalesce(rv.payload->>'number',''), d);
      return '{"ok":true}';
    when 'settings' then perform app.need('owner');
      update app.settings set store_name=d->>'store_name', tagline=d->>'tagline', address=d->>'address', phone=coalesce(d->>'phone',''), footer=d->>'footer',
        discount_limit_pct=(d->>'discount_limit_pct')::numeric, cashier_expense_limit=(d->>'cashier_expense_limit')::bigint,
        min_dp_pct=(d->>'min_dp_pct')::numeric, paper_mm=(d->>'paper_mm')::int where id=1;
      perform app.log('pengaturan','Pengaturan diubah', jsonb_build_object('sebelum',to_jsonb(st)-'logo','sesudah',d-'logo')); return '{"ok":true}';
    when 'account' then perform app.need('owner');
      if nullif(d->>'id','') is null then insert into app.accounts(name,type,sort) values(d->>'name',d->>'type',9);
      else update app.accounts set name=d->>'name' where id=(d->>'id')::uuid; end if;
      return '{"ok":true}';
    when 'user' then perform app.need('owner');
      if (d->>'id')::uuid = p.id then raise exception 'Tidak bisa mengubah akun sendiri'; end if;
      update app.profiles set role=d->>'role', active=(d->>'active')::boolean, can_view_profit=coalesce((d->>'can_view_profit')::boolean,false), full_name=d->>'full_name'
        where id=(d->>'id')::uuid and role<>'owner' and d->>'role' in ('admin','cashier');
      perform app.log('pengguna', d->>'full_name', d); return '{"ok":true}';
    when 'prefs' then update app.profiles set dark=(d->>'dark')::boolean where id=p.id; return '{"ok":true}';
    when 'session' then
      if d->>'event' is null or d->>'event' not in ('login','logout') then raise exception 'Aksi tidak dikenal'; end if;
      perform app.log(d->>'event', p.full_name); return '{"ok":true}';
    when 'device' then
      select to_jsonb(x.code) into res from app.devices x where device_id=(d->>'device_id')::uuid;
      if res is null then
        perform pg_advisory_xact_lock(771);
        insert into app.devices(code,device_id,user_id) values('K'||((select count(*) from app.devices)+1),(d->>'device_id')::uuid,p.id) returning to_jsonb(code) into res;
      end if;
      return jsonb_build_object('code',res);
    else raise exception 'Aksi tidak dikenal';
  end case;
end $$;
