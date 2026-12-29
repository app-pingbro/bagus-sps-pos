-- Stok bisa diubah dari formulir Ubah Produk (produk biasa & tiap varian), tercatat sebagai 'penyesuaian'.
-- Butuh 0018. Aman diulang; hanya mengganti fungsi, data tidak diubah.
do $$ begin
  if not exists(select 1 from information_schema.columns where table_schema='app' and table_name='products' and column_name='sort_order') then
    raise exception 'Jalankan 0018_urutan_varian.sql terlebih dahulu';
  end if;
end $$;

create or replace function app.w_product(d jsonb) returns jsonb language plpgsql as $$
declare pid uuid := coalesce(nullif(d->>'id','')::uuid, gen_random_uuid()); u jsonb; uid_ uuid; old app.product_units; keep uuid[]:='{}'; isnew boolean; n int:=0; cur numeric; target numeric; size numeric;
begin
  if coalesce(trim(d->>'name'),'')='' or coalesce(trim(d->>'sku'),'')='' or coalesce(trim(d->>'base_unit'),'')='' then raise exception 'Nama, SKU, dan satuan dasar wajib diisi'; end if;
  if coalesce(jsonb_array_length(d->'units'),0)=0 then raise exception 'Minimal satu satuan jual'; end if;
  if exists(select 1 from app.products where lower(sku)=lower(trim(d->>'sku')) and id<>pid) then raise exception 'SKU sudah dipakai'; end if;
  isnew := not exists(select 1 from app.products where id=pid);
  -- barcode tidak boleh dipakai dua produk (dicek saat produk baru atau barcode diganti)
  if nullif(trim(d->>'barcode'),'') is not null and (select barcode from app.products where id=pid) is distinct from trim(d->>'barcode')
     and exists(select 1 from app.products where lower(barcode)=lower(trim(d->>'barcode')) and id<>pid) then raise exception 'Barcode sudah dipakai produk lain'; end if;
  insert into app.products(id,sku,barcode,name,category_id,description,base_unit,min_stock,image_path,active)
  values(pid,trim(d->>'sku'),nullif(trim(d->>'barcode'),''),trim(d->>'name'),nullif(d->>'category_id','')::uuid,coalesce(d->>'description',''),trim(d->>'base_unit'),coalesce((d->>'min_stock')::numeric,0),d->>'image_path',coalesce((d->>'active')::boolean,true))
  on conflict(id) do update set sku=excluded.sku,barcode=excluded.barcode,name=excluded.name,category_id=excluded.category_id,description=excluded.description,base_unit=excluded.base_unit,min_stock=excluded.min_stock,image_path=excluded.image_path,active=excluded.active,updated_at=now();
  for u in select * from jsonb_array_elements(d->'units') loop
    uid_ := coalesce(nullif(u->>'id','')::uuid, gen_random_uuid()); keep := keep||uid_; n:=n+1;
    select * into old from app.product_units where id=uid_;
    if old.id is not null and old.product_id<>pid then raise exception 'Satuan milik produk lain'; end if;
    if old.id is not null and (old.price_retail<>(u->>'price_retail')::bigint or old.price_wholesale<>(u->>'price_wholesale')::bigint) then
      insert into app.price_history(unit_id,price_retail,price_wholesale) values(uid_,old.price_retail,old.price_wholesale);
      perform app.log('ubah_harga', (d->>'name')||' '||old.name||': '||app.rp(old.price_retail)||' → '||app.rp((u->>'price_retail')::bigint), jsonb_build_object('sebelum',to_jsonb(old),'sesudah',u));
    end if;
    insert into app.product_units(id,product_id,name,factor,price_retail,price_wholesale,sort)
    values(uid_,pid,u->>'name',(u->>'factor')::numeric,(u->>'price_retail')::bigint,(u->>'price_wholesale')::bigint,n)
    on conflict(id) do update set name=excluded.name,factor=excluded.factor,price_retail=excluded.price_retail,price_wholesale=excluded.price_wholesale,sort=excluded.sort,active=true;
  end loop;
  update app.product_units set active=false where product_id=pid and not (id=any(keep));
  if d ? 'unlimited' then update app.products set unlimited=coalesce((d->>'unlimited')::boolean,false) where id=pid; end if;
  -- modal awal & stok awal hanya saat produk baru
  if isnew then
    insert into app.product_costs values(pid, coalesce((d->>'cost')::numeric,0));
    insert into app.product_stock values(pid,0) on conflict do nothing;
    if coalesce((d->>'opening_stock')::numeric,0)<>0 then
      insert into app.stock_movements(product_id,qty,type,note,user_id) values(pid,(d->>'opening_stock')::numeric,'stok awal','Stok awal',auth.uid()); end if;
  -- stok produk lama diubah dari formulir: selalu lewat pergerakan 'penyesuaian', tidak menimpa angka stok
  elsif d->>'stock_set' is not null and not coalesce((select unlimited from app.products where id=pid),false) then
    target := round((d->>'stock_set')::numeric,3);
    if target<0 then raise exception 'Angka tidak boleh negatif'; end if;
    insert into app.product_stock values(pid,0) on conflict do nothing;
    select qty into cur from app.product_stock where product_id=pid for update;
    select app.pcs_size(x) into size from app.products x where x.id=pid;
    -- ada penjualan/pembelian setelah formulir dibuka: jangan ditimpa
    if d->>'stock_seen' is null or round((d->>'stock_seen')::numeric,3)<>cur then
      raise exception 'Stok % sudah berubah (sekarang % pcs). Tutup formulir lalu buka lagi.', d->>'name', round(cur/size,2)::float8; end if;
    if target<>cur then
      insert into app.stock_movements(product_id,qty,type,note,user_id) values(pid,target-cur,'penyesuaian','Ubah Produk',auth.uid());
      perform app.log('stok_penyesuaian', (d->>'name')||': '||round(cur/size,2)::float8||' → '||round(target/size,2)::float8||' pcs',
        jsonb_build_object('product_id',pid,'sebelum',cur,'sesudah',target));
    end if;
  end if;
  perform app.log(case when isnew then 'produk_baru' else 'produk_ubah' end, d->>'name');
  return jsonb_build_object('id',pid);
end $$;
revoke all on function app.w_product(jsonb) from public;

create or replace function app.w_product_group(d jsonb) returns jsonb language plpgsql as $$
declare gid uuid := coalesce(nullif(d->>'group_id','')::uuid, gen_random_uuid()); single boolean := coalesce((d->>'single')::boolean,false);
  gname text := trim(coalesce(d->>'name','')); v jsonb; pr app.products; units jsonb; payload jsonb; size numeric; vname text; pid uuid; retail bigint; whole bigint; names text[]:='{}'; old_cost numeric; pos int:=0;
begin
  if gname='' then raise exception 'Nama produk wajib diisi'; end if;
  if coalesce(jsonb_array_length(d->'variants'),0)=0 then raise exception 'Minimal satu varian'; end if;
  if single and jsonb_array_length(d->'variants')<>1 then raise exception 'Sisakan satu varian untuk menonaktifkan varian'; end if;
  if exists(select 1 from jsonb_array_elements_text(coalesce(d->'remove','[]')) x
            where not exists(select 1 from app.products p where p.id=x::uuid and p.group_id=gid)) then raise exception 'Varian yang dihapus bukan milik produk ini'; end if;
  if not single then
    insert into app.product_groups(id,name) values(gid,gname) on conflict(id) do update set name=excluded.name;
  end if;
  if jsonb_array_length(coalesce(d->'remove','[]'))>0 then perform app.w_product_state(jsonb_build_object('op','delete','ids',d->'remove')); end if;
  if not single then insert into app.product_groups(id,name) values(gid,gname) on conflict do nothing; end if;
  for v in select * from jsonb_array_elements(d->'variants') loop
    pos := pos+1;
    vname := trim(coalesce(v->>'variant',''));
    if not single then
      if vname='' then raise exception 'Nama varian wajib diisi'; end if;
      if lower(vname) = any(names) then raise exception 'Nama varian % dipakai dua kali', vname; end if;
      names := names || lower(vname);
    end if;
    retail := coalesce((v->>'price_retail')::bigint,0); whole := coalesce(nullif((v->>'price_wholesale')::bigint,0), retail);
    if retail<0 or whole<0 or coalesce((v->>'min')::numeric,0)<0 or coalesce((v->>'cost')::numeric,0)<0 or coalesce((v->>'stock')::numeric,0)<0 then raise exception 'Angka tidak boleh negatif'; end if;
    payload := jsonb_build_object('sku',v->>'sku','barcode',v->>'barcode','name',case when single then gname else gname||' - '||vname end,
      'category_id',d->>'category_id','description',coalesce(d->>'description',''),'image_path',d->>'image_path');
    if nullif(v->>'id','') is null then
      payload := payload || jsonb_build_object('base_unit','pcs','min_stock',coalesce((v->>'min')::numeric,0),'cost',coalesce((v->>'cost')::numeric,0),
        'opening_stock',coalesce((v->>'stock')::numeric,0),'units',jsonb_build_array(jsonb_build_object('name','pcs','factor',1,'price_retail',retail,'price_wholesale',whole)));
    else
      select * into pr from app.products where id=(v->>'id')::uuid;
      if pr.id is null or (pr.group_id is not null and pr.group_id<>gid) then raise exception 'Varian bukan milik produk ini'; end if;
      size := app.pcs_size(pr);
      select jsonb_agg(jsonb_build_object('id',u.id,'name',u.name,'factor',u.factor,
          'price_retail',case when u.n=1 then retail else u.price_retail end,'price_wholesale',case when u.n=1 then whole else u.price_wholesale end) order by u.n) into units
        from (select x.*, row_number() over (order by x.sort) n from app.product_units x where x.product_id=pr.id and x.active) u;
      payload := to_jsonb(pr) || payload || jsonb_build_object('units',units,
        'min_stock',case when (v->>'min')::numeric is null or (v->>'min')::numeric=round(pr.min_stock/size,2) then pr.min_stock else round((v->>'min')::numeric*size,3) end);
    end if;
    payload := payload || jsonb_build_object('unlimited', coalesce((v->>'unlimited')::boolean,
      (select (to_jsonb(x)->>'unlimited')::boolean from app.products x where x.id=nullif(v->>'id','')::uuid), false));
    -- to_jsonb(pr) tidak membawa kunci ini; hanya dikirim bila stok varian lama diubah
    payload := payload || jsonb_build_object('stock_set',v->'stock_set','stock_seen',v->'stock_seen');
    pid := (app.w_product(payload)->>'id')::uuid;
    -- modal varian lama diubah manual: hanya bila dikirim 'set_cost' (per pcs), disimpan per satuan dasar
    if nullif(v->>'id','') is not null and nullif(v->>'set_cost','') is not null then
      if (v->>'set_cost')::numeric<0 then raise exception 'Angka tidak boleh negatif'; end if;
      select coalesce((select avg_cost from app.product_costs where product_id=pid),0) into old_cost;
      insert into app.product_costs values(pid, round((v->>'set_cost')::numeric/size,4))
        on conflict(product_id) do update set avg_cost=excluded.avg_cost;
      perform app.log('ubah_modal', (payload->>'name')||': '||app.rp(round(old_cost*size)::bigint)||' → '||app.rp(round((v->>'set_cost')::numeric)::bigint),
        jsonb_build_object('product_id',pid,'sebelum',old_cost,'sesudah',round((v->>'set_cost')::numeric/size,4)));
    end if;
    update app.products set group_id=case when single then null else gid end, variant_name=case when single then null else vname end,
      sort_order=case when single then null else pos end where id=pid;
  end loop;
  -- varian yang tidak ikut dikirim (mis. tersembunyi/arsip) tetap memakai nama induk terbaru
  if not single then update app.products set name=gname||' - '||variant_name where group_id=gid; end if;
  delete from app.product_groups g where not exists(select 1 from app.products p where p.group_id=g.id);
  return jsonb_build_object('group_id',case when single then null else gid end);
end $$;
revoke all on function app.w_product_group(jsonb) from public;
