-- Manajemen Stok: ringkasan, ekspor, dan import Excel. Tidak menambah atau mengubah tabel.

-- Isi 1 pcs dalam satuan dasar: produk pcs = 1, lainnya = isi satuan jual pertama.
create or replace function app.pcs_size(pr app.products) returns numeric language sql stable as $$
  select case when lower(pr.base_unit)='pcs' then 1::numeric
    else coalesce((select factor from app.product_units where product_id=pr.id and active order by sort limit 1),1) end
$$;

create or replace function app.r_stock_summary() returns jsonb language sql stable as $$
  select jsonb_build_object(
    'units', coalesce(round(sum(greatest(st.qty,0)/app.pcs_size(pr)) filter (where not coalesce((to_jsonb(pr)->>'unlimited')::boolean,false)),2),0)::float8,
    'products', count(*),
    'low', count(*) filter (where not coalesce((to_jsonb(pr)->>'unlimited')::boolean,false) and st.qty>0 and st.qty<=pr.min_stock),
    'out', count(*) filter (where not coalesce((to_jsonb(pr)->>'unlimited')::boolean,false) and coalesce(st.qty,0)<=0),
    'value', coalesce(round(sum(greatest(st.qty,0)*c.avg_cost) filter (where not coalesce((to_jsonb(pr)->>'unlimited')::boolean,false))),0)::bigint)
  from app.products pr
  left join app.product_stock st on st.product_id=pr.id
  left join app.product_costs c on c.product_id=pr.id
  where not coalesce((to_jsonb(pr)->>'archived')::boolean,false)  -- produk tersembunyi tetap dihitung karena barangnya ada
$$;

create or replace function app.r_stock_export() returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('sku',pr.sku,'barcode',pr.barcode,'name',pr.name,'category',cat.name,'unit',u.name,
    'cost',round(coalesce(c.avg_cost,0)*app.pcs_size(pr),2)::float8,'retail',u.price_retail,'wholesale',u.price_wholesale,
    'stock',case when not coalesce((to_jsonb(pr)->>'unlimited')::boolean,false) then round(coalesce(st.qty,0)/app.pcs_size(pr),2)::float8 end,'min',case when not coalesce((to_jsonb(pr)->>'unlimited')::boolean,false) then round(pr.min_stock/app.pcs_size(pr),2)::float8 end) order by pr.name),'[]')
  from app.products pr
  left join app.categories cat on cat.id=pr.category_id
  left join app.product_stock st on st.product_id=pr.id
  left join app.product_costs c on c.product_id=pr.id
  left join lateral (select * from app.product_units x where x.product_id=pr.id and x.active order by x.sort limit 1) u on true
  where not coalesce((to_jsonb(pr)->>'archived')::boolean,false)
$$;

-- Tiap baris berdiri sendiri: baris yang gagal dibatalkan dan dilaporkan, baris lain tetap tersimpan.
-- Stok ditulis sebagai nilai akhir (selisih), tidak pernah ditambahkan, sehingga tidak terhitung ganda.
create or replace function app.w_product_import(d jsonb) returns jsonb language plpgsql as $$
declare r jsonb; pr app.products; cat uuid; units jsonb; size numeric; cur numeric; diff numeric; k text;
  v_sku text; v_barcode text; v_cat text; v_stock numeric; v_min numeric; res jsonb;
  created int:=0; updated int:=0; skipped int:=0; failed jsonb:='[]';
begin
  if jsonb_array_length(coalesce(d->'rows','[]'))>500 then raise exception 'Maksimal 500 baris per kiriman'; end if;
  for r in select * from jsonb_array_elements(d->'rows') loop
    begin
      v_sku := trim(coalesce(r->>'sku','')); v_barcode := nullif(trim(coalesce(r->>'barcode','')),''); v_cat := nullif(trim(coalesce(r->>'category','')),'');
      v_stock := (r->>'stock')::numeric; v_min := (r->>'min')::numeric;
      if v_sku='' then raise exception 'SKU wajib diisi'; end if;
      foreach k in array array['cost','retail','wholesale','stock','min'] loop
        if (r->>k)::numeric < 0 then raise exception 'Angka tidak boleh negatif'; end if; end loop;
      select * into pr from app.products where lower(sku)=lower(v_sku);
      if pr.id is not null and coalesce(d->>'mode','skip')<>'update' then skipped := skipped+1; continue; end if;
      if pr.id is not null and coalesce((to_jsonb(pr)->>'archived')::boolean,false) then raise exception 'SKU ada di arsip. Pulihkan produknya dulu'; end if;
      cat := null;
      if v_cat is not null then
        select id into cat from app.categories where lower(name)=lower(v_cat);
        if cat is null then insert into app.categories(name) values(v_cat) returning id into cat; end if;
      end if;
      if pr.id is null then
        if coalesce(trim(r->>'name'),'')='' or coalesce(trim(r->>'unit'),'')='' or r->>'retail' is null then
          raise exception 'Produk baru wajib punya Nama Produk, Satuan, dan Harga Jual'; end if;
        perform app.w_product(jsonb_build_object('sku',v_sku,'barcode',v_barcode,'name',r->>'name','category_id',cat,'base_unit','pcs',
          'min_stock',coalesce(v_min,0),'cost',coalesce((r->>'cost')::numeric,0),'opening_stock',coalesce(v_stock,0),
          'units',jsonb_build_array(jsonb_build_object('name',trim(r->>'unit'),'factor',1,'price_retail',(r->>'retail')::bigint,
            'price_wholesale',coalesce((r->>'wholesale')::bigint,(r->>'retail')::bigint)))));
        created := created+1;
      else
        size := app.pcs_size(pr);
        select jsonb_agg(jsonb_build_object('id',u.id,'factor',u.factor,
            'name',case when u.n=1 then coalesce(nullif(trim(r->>'unit'),''),u.name) else u.name end,
            'price_retail',case when u.n=1 then coalesce((r->>'retail')::bigint,u.price_retail) else u.price_retail end,
            'price_wholesale',case when u.n=1 then coalesce((r->>'wholesale')::bigint,u.price_wholesale) else u.price_wholesale end) order by u.n) into units
          from (select x.*, row_number() over (order by x.sort) n from app.product_units x where x.product_id=pr.id and x.active) u;
        perform app.w_product(to_jsonb(pr) || jsonb_build_object('units',units,
          'barcode',coalesce(v_barcode,pr.barcode),
          'name',case when to_jsonb(pr)->>'variant_name' is not null then pr.name else coalesce(nullif(trim(r->>'name'),''),pr.name) end,
          'category_id',coalesce(cat,pr.category_id),
          'min_stock',case when v_min is null or v_min=round(pr.min_stock/size,2) then pr.min_stock else round(v_min*size,3) end));
        if coalesce((d->>'sync_stock')::boolean,false) and v_stock is not null and not coalesce((to_jsonb(pr)->>'unlimited')::boolean,false) then
          select qty into cur from app.product_stock where product_id=pr.id for update;
          if v_stock <> round(coalesce(cur,0)/size,2) then
            diff := round(v_stock*size - coalesce(cur,0),3);
            insert into app.stock_movements(product_id,qty,type,note,user_id) values(pr.id,diff,'penyesuaian','Import Excel',auth.uid());
          end if;
        end if;
        updated := updated+1;
      end if;
    exception when others then
      failed := failed || jsonb_build_object('row',r->'row','sku',v_sku,'message',sqlerrm);
    end;
  end loop;
  res := jsonb_build_object('created',created,'updated',updated,'skipped',skipped,'failed',failed);
  perform app.log('import_produk', format('%s baru, %s diperbarui, %s dilewati, %s gagal', created, updated, skipped, jsonb_array_length(failed)), res);
  return res;
end $$;
revoke all on function app.pcs_size(app.products), app.r_stock_summary(), app.r_stock_export(), app.w_product_import(jsonb) from public;
