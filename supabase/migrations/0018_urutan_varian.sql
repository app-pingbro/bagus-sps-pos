-- Urutan varian mengikuti urutan input pengguna.
-- Menambah kolom app.products.sort_order; tidak mengubah harga, SKU, stok, modal, atau transaksi. Aman dijalankan ulang.
-- Sudah mencakup isi 0017 (modal varian).
alter table app.products add column if not exists sort_order int;

-- Varian lama: pulihkan urutan input dari log audit 'produk_baru' (dicatat satu per satu sesuai urutan input).
-- Hanya mengisi yang masih kosong, sehingga urutan yang sudah Anda atur tidak tertimpa.
with k as (
  select p.id, p.group_id, p.name, coalesce(
    (select max(a.id) from app.audit_logs a where a.action='produk_baru' and a.detail=p.name),
    (select max(a.id) from app.stock_movements m join app.audit_logs a on a.created_at=m.created_at and a.action='produk_baru'
       and right(a.detail,length(p.variant_name)+3)=' - '||p.variant_name where m.product_id=p.id and m.type='stok awal'),
    (select max(a.id) from app.audit_logs a where a.action='produk_baru' and a.detail=g.name)) log_id
  from app.products p join app.product_groups g on g.id=p.group_id
  where exists(select 1 from app.products x where x.group_id=p.group_id and x.sort_order is null)
), n as (
  select id, row_number() over (partition by group_id order by log_id nulls last, name) i from k
)
update app.products p set sort_order=n.i from n where p.id=n.id and p.sort_order is null;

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

create or replace function app.r_pos(p app.profiles) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'me', jsonb_build_object('id',p.id,'name',p.full_name,'email',p.email,'role',p.role,'can_view_profit',p.can_view_profit,'dark',p.dark),
    'settings', (select to_jsonb(s) from app.settings s),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name),'[]') from app.categories),
    -- sengaja TANPA harga modal
    'products', (select coalesce(jsonb_agg(jsonb_build_object('id',pr.id,'sku',pr.sku,'barcode',pr.barcode,'name',pr.name,'category_id',pr.category_id,
        'description',pr.description,'base_unit',pr.base_unit,'min_stock',pr.min_stock,'image_path',pr.image_path,'active',pr.active,
        'group_id',to_jsonb(pr)->'group_id','variant_name',to_jsonb(pr)->'variant_name','unlimited',coalesce((to_jsonb(pr)->>'unlimited')::boolean,false),'archived',coalesce((to_jsonb(pr)->>'archived')::boolean,false),
        'stock',coalesce((select qty from app.product_stock where product_id=pr.id),0),
        'units',(select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'name',u.name,'factor',u.factor,'price_retail',u.price_retail,'price_wholesale',u.price_wholesale) order by u.sort),'[]')
                 from app.product_units u where u.product_id=pr.id and u.active)) -- urut nama produk induk; di dalam satu induk mengikuti urutan input (sort_order)
        order by coalesce((select g.name from app.product_groups g where g.id=pr.group_id), pr.name), pr.group_id, pr.sort_order nulls last, pr.name),'[]') from app.products pr),
    'customers', (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'phone',phone,'price_type',price_type) order by name),'[]') from app.customers c where not coalesce((to_jsonb(c)->>'archived')::boolean,false)),
    'accounts', (select jsonb_agg(jsonb_build_object('id',id,'name',name,'type',type) order by sort,name) from app.accounts where active),
    'expense_categories', (select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name) from app.expense_categories),
    'notifications', app.notifications(p),
    'approvals_pending', case when p.role='owner' then (select count(*) from app.approvals where status='pending') + (select count(*) from app.sync_reviews where status='open') else 0 end)
$$;
