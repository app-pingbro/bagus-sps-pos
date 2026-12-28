-- Harga Modal varian yang sudah tersimpan bisa diubah dari formulir produk.
-- Hanya mengganti fungsi; tidak mengubah tabel atau data. Aman dijalankan ulang.
create or replace function app.w_product_group(d jsonb) returns jsonb language plpgsql as $$
declare gid uuid := coalesce(nullif(d->>'group_id','')::uuid, gen_random_uuid()); single boolean := coalesce((d->>'single')::boolean,false);
  gname text := trim(coalesce(d->>'name','')); v jsonb; pr app.products; units jsonb; payload jsonb; size numeric; vname text; pid uuid; retail bigint; whole bigint; names text[]:='{}'; old_cost numeric;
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
    update app.products set group_id=case when single then null else gid end, variant_name=case when single then null else vname end where id=pid;
  end loop;
  -- varian yang tidak ikut dikirim (mis. tersembunyi/arsip) tetap memakai nama induk terbaru
  if not single then update app.products set name=gname||' - '||variant_name where group_id=gid; end if;
  delete from app.product_groups g where not exists(select 1 from app.products p where p.group_id=g.id);
  return jsonb_build_object('group_id',case when single then null else gid end);
end $$;
revoke all on function app.w_product_group(jsonb) from public;
