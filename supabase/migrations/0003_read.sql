-- Logika baca: satu panggilan untuk satu layar, disaring sesuai peran.
create or replace function app.status_of(s app.sales) returns text language sql immutable as $$
  select case when s.void then 'Dibatalkan' when s.has_return then 'Diretur'
    when s.paid >= s.total then 'Lunas' when s.paid > 0 then 'Sebagian' else 'Belum Dibayar' end
$$;
create or replace function app.day(t timestamptz) returns date language sql immutable as $$ select (t at time zone 'Asia/Makassar')::date $$;

create or replace function app.sale_row(s app.sales) returns jsonb language sql stable as $$
  select jsonb_build_object('id',s.id,'number',s.number,'created_at',s.created_at,'total',s.total,'paid',s.paid,'returned',s.returned,
    'due',case when s.void then 0 else greatest(s.total-s.returned-s.paid,0) end,'discount',s.discount,'method',s.method,'status',app.status_of(s),
    'customer_id',s.customer_id,'customer',coalesce((select name from app.customers where id=s.customer_id),'Pelanggan Umum'),
    'cashier_id',s.cashier_id,'cashier',(select full_name from app.profiles where id=s.cashier_id))
$$;

create or replace function app.balances() returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'type',a.type,
    'balance',coalesce((select sum(amount) from app.cash_entries e where e.account_id=a.id),0)) order by a.sort, a.name),'[]')
  from app.accounts a where a.active
$$;

create or replace function app.notifications(p app.profiles) returns jsonb language plpgsql stable as $$
declare n jsonb:='[]'; r record; mgr boolean := p.role in ('owner','admin');
begin
  if p.role='owner' then
    for r in select * from app.approvals where status='pending' order by created_at desc limit 20 loop
      n := n || jsonb_build_object('kind','persetujuan','title','Permintaan persetujuan','body',r.summary,'link','/persetujuan'); end loop;
    if exists(select 1 from app.sync_reviews where status='open') then
      n := n || jsonb_build_object('kind','sinkron','title','Transaksi perlu ditinjau','body',(select count(*) from app.sync_reviews where status='open')||' transaksi ditolak saat sinkron','link','/persetujuan'); end if;
  end if;
  for r in select pr.name, st.qty, pr.base_unit, pr.min_stock from app.products pr join app.product_stock st on st.product_id=pr.id
           where pr.active and st.qty <= pr.min_stock and not coalesce((to_jsonb(pr)->>'unlimited')::boolean,false) order by st.qty limit 30 loop
    n := n || jsonb_build_object('kind','stok','title',case when r.qty<=0 then 'Stok habis' else 'Stok menipis' end,'body',r.name||': '||r.qty::float8||' '||r.base_unit,'link',case when mgr then '/stok' else '/kasir' end);
  end loop;
  for r in select s.number, s.total-s.returned-s.paid due from app.sales s
           where not s.void and s.total-s.returned-s.paid>0 and (mgr or s.cashier_id=p.id) order by s.created_at limit 20 loop
    n := n || jsonb_build_object('kind','piutang','title','Belum lunas','body',r.number||' sisa '||app.rp(r.due),'link','/rekap'); end loop;
  if mgr then
    if not exists(select 1 from app.cash_audits where created_at > now()-interval '7 days') then
      n := n || jsonb_build_object('kind','audit','title','Audit kas mingguan belum dilakukan','body','Cocokkan uang nyata dengan catatan.','link','/keuangan'); end if;
    if (select status from app.cash_audits order by created_at desc limit 1)='Perlu Pemeriksaan' then
      n := n || jsonb_build_object('kind','audit','title','Selisih audit kas','body','Audit terakhir perlu pemeriksaan.','link','/keuangan'); end if;
  end if;
  return n;
end $$;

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
                 from app.product_units u where u.product_id=pr.id and u.active)) order by pr.name),'[]') from app.products pr),
    'customers', (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'phone',phone,'price_type',price_type) order by name),'[]') from app.customers c where not coalesce((to_jsonb(c)->>'archived')::boolean,false)),
    'accounts', (select jsonb_agg(jsonb_build_object('id',id,'name',name,'type',type) order by sort,name) from app.accounts where active),
    'expense_categories', (select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name) from app.expense_categories),
    'notifications', app.notifications(p),
    'approvals_pending', case when p.role='owner' then (select count(*) from app.approvals where status='pending') + (select count(*) from app.sync_reviews where status='open') else 0 end)
$$;

create or replace function app.gross(d1 date, d2 date) returns bigint language sql stable as $$
  select coalesce(round(sum(s.total - s.returned - (select coalesce(sum((i.qty - c.restocked_qty)*i.factor*c.cost_base),0)
      from app.sale_items i join app.sale_item_costs c on c.item_id=i.id where i.sale_id=s.id))),0)::bigint
  from app.sales s where not s.void and app.day(s.created_at) between d1 and d2
$$;

create or replace function app.r_dashboard(p app.profiles, d jsonb) returns jsonb language plpgsql stable as $$
declare d2 date := coalesce((d->>'to')::date, app.day(now())); d1 date := coalesce((d->>'from')::date, app.day(now()));
  prof boolean := p.role='owner' or (p.role='admin' and p.can_view_profit); mgr boolean := p.role in ('owner','admin');
  len int; res jsonb; rev bigint; cnt int; prev bigint;
begin
  len := d2-d1+1;
  select coalesce(sum(total-returned),0), count(*) into rev,cnt from app.sales where not void and app.day(created_at) between d1 and d2 and (mgr or cashier_id=p.id);
  select coalesce(sum(total-returned),0) into prev from app.sales where not void and app.day(created_at) between d1-len and d1-1 and (mgr or cashier_id=p.id);
  res := jsonb_build_object('revenue',rev,'count',cnt,'previous',prev,
    'recent',(select coalesce(jsonb_agg(app.sale_row(s) order by s.created_at desc),'[]') from (select * from app.sales where mgr or cashier_id=p.id order by created_at desc limit 6) s));
  if not mgr then return res; end if;
  res := res || jsonb_build_object(
    'accounts', case when p.role='owner' then app.balances() else app.balances() end,
    'receivable',(select coalesce(sum(total-returned-paid),0) from app.sales where not void and total-returned>paid),
    'receivable_count',(select count(*) from app.sales where not void and total-returned>paid),
    'debt',(select coalesce(sum(total-paid),0) from app.purchases where total>paid),
    'debt_count',(select count(*) from app.purchases where total>paid),
    'chart',(select jsonb_agg(jsonb_build_object('date',g::date,
        'revenue',coalesce((select sum(total-returned) from app.sales where not void and app.day(created_at)=g::date),0),
        'gross',case when prof then app.gross(g::date,g::date) end,
        'expense',coalesce((select -sum(amount) from app.cash_entries where type='expense' and app.day(created_at)=g::date),0)) order by g)
      from generate_series(greatest(d1, d2-30) - case when len<7 then 7-len else 0 end, d2, interval '1 day') g),
    'monthly',(select jsonb_agg(jsonb_build_object('date',to_char(g,'YYYY-MM'),
        'revenue',coalesce((select sum(total-returned) from app.sales where not void and app.day(created_at) >= g::date and app.day(created_at) < (g + interval '1 month')::date),0)) order by g)
      from generate_series(date_trunc('month',d2::timestamp)-interval '5 month', date_trunc('month',d2::timestamp), interval '1 month') g),
    'top',(select coalesce(jsonb_agg(x),'[]') from (select i.name, sum(round((i.qty-i.returned_qty)*i.price))::bigint total, sum((i.qty-i.returned_qty)*i.factor)::float8 qty from app.sale_items i join app.sales s on s.id=i.sale_id
        where not s.void and app.day(s.created_at) between d1 and d2 group by i.name order by 2 desc limit 5) x),
    'low',(select coalesce(jsonb_agg(x),'[]') from (select pr.name, st.qty::float8 qty, pr.base_unit unit from app.products pr join app.product_stock st on st.product_id=pr.id where pr.active and st.qty<=pr.min_stock and not coalesce((to_jsonb(pr)->>'unlimited')::boolean,false) order by st.qty limit 6) x),
    'methods',(select coalesce(jsonb_agg(x),'[]') from (select method, sum(amount) total from app.sale_payments sp where app.day(sp.created_at) between d1 and d2 and not exists(select 1 from app.sales s where s.id=sp.sale_id and s.void) group by method) x),
    'expenses',(select coalesce(jsonb_agg(x),'[]') from (select note, -amount amount, created_at from app.cash_entries where type='expense' order by created_at desc limit 5) x),
    'audit',(select to_jsonb(a) || jsonb_build_object('by',(select full_name from app.profiles where id=a.user_id)) from app.cash_audits a order by created_at desc limit 1),
    'activity',(select coalesce(jsonb_agg(x),'[]') from (select l.action, l.detail, l.created_at, pr.full_name who from app.audit_logs l left join app.profiles pr on pr.id=l.user_id
        where l.action not in ('login','logout') order by l.created_at desc limit 8) x));
  if prof then res := res || jsonb_build_object('gross', app.gross(d1,d2)); end if;
  return res;
end $$;

create or replace function app.r_report(p app.profiles, d jsonb) returns jsonb language plpgsql stable as $$
declare d2 date := coalesce((d->>'to')::date, app.day(now())); d1 date := coalesce((d->>'from')::date, app.day(now()));
  k text := d->>'kind'; prof boolean := p.role='owner' or (p.role='admin' and p.can_view_profit); rows jsonb; summ jsonb; g bigint; ex bigint; inc bigint;
begin
  if k='penjualan' then
    select coalesce(jsonb_agg(jsonb_build_object('Tanggal',to_char(s.created_at at time zone 'Asia/Makassar','DD/MM/YYYY HH24:MI'),'Nomor',s.number,
      'Pelanggan',coalesce(c.name,'Pelanggan Umum'),'Kasir',pr.full_name,'Metode',s.method,'Status',app.status_of(s),'Diskon',s.discount,'Total',s.total,'Retur',s.returned,'Dibayar',s.paid,
      'Piutang',case when s.void then 0 else greatest(s.total-s.returned-s.paid,0) end) order by s.created_at),'[]') into rows
    from app.sales s left join app.customers c on c.id=s.customer_id join app.profiles pr on pr.id=s.cashier_id where app.day(s.created_at) between d1 and d2;
    select jsonb_build_object('Omzet',coalesce(sum(total-returned),0),'Diskon',coalesce(sum(discount),0),'Dibayar',coalesce(sum(paid),0),'Piutang',coalesce(sum(greatest(total-returned-paid,0)),0))
      into summ from app.sales where not void and app.day(created_at) between d1 and d2;
    if prof then summ := summ || jsonb_build_object('Keuntungan Kotor',app.gross(d1,d2)); end if;
  elsif k='stok' then
    select coalesce(jsonb_agg(jsonb_build_object('SKU',pr.sku,'Produk',pr.name,'Kategori',c.name,'Stok',case when coalesce((to_jsonb(pr)->>'unlimited')::boolean,false) then to_jsonb('Unlimited'::text) else to_jsonb(st.qty::float8) end,'Satuan',pr.base_unit,'Minimum',pr.min_stock::float8,
      'Terjual',coalesce((select sum((i.qty-i.returned_qty)*i.factor) from app.sale_items i join app.sales s on s.id=i.sale_id where i.product_id=pr.id and not s.void and app.day(s.created_at) between d1 and d2),0)::float8)
      || case when p.role='owner' then jsonb_build_object('Nilai Persediaan',case when coalesce((to_jsonb(pr)->>'unlimited')::boolean,false) then 0 else round(greatest(st.qty,0)*pc.avg_cost) end) else '{}'::jsonb end order by pr.name),'[]') into rows
    from app.products pr left join app.categories c on c.id=pr.category_id join app.product_stock st on st.product_id=pr.id join app.product_costs pc on pc.product_id=pr.id where not coalesce((to_jsonb(pr)->>'archived')::boolean,false);
    summ := jsonb_build_object('Jumlah SKU',jsonb_array_length(rows));
    if p.role='owner' then summ := summ || jsonb_build_object('Nilai Persediaan',(select coalesce(sum((x->>'Nilai Persediaan')::numeric),0) from jsonb_array_elements(rows) x)); end if;
  elsif k='mutasi' then
    select coalesce(jsonb_agg(jsonb_build_object('Tanggal',to_char(m.created_at at time zone 'Asia/Makassar','DD/MM/YYYY HH24:MI'),'Produk',pr.name,'Jenis',m.type,'Jumlah',m.qty::float8,'Satuan',pr.base_unit,'Catatan',m.note) order by m.created_at),'[]') into rows
    from app.stock_movements m join app.products pr on pr.id=m.product_id where app.day(m.created_at) between d1 and d2;
    summ := jsonb_build_object('Baris',jsonb_array_length(rows));
  elsif k='keuangan' then
    if p.role<>'owner' and not prof then raise exception 'AKSES: Hanya Owner'; end if;
    select coalesce(jsonb_agg(jsonb_build_object('Tanggal',to_char(e.created_at at time zone 'Asia/Makassar','DD/MM/YYYY HH24:MI'),'Akun',a.name,'Jenis',e.type,'Keterangan',e.note,'Masuk',greatest(e.amount,0),'Keluar',greatest(-e.amount,0)) order by e.created_at),'[]') into rows
    from app.cash_entries e join app.accounts a on a.id=e.account_id where app.day(e.created_at) between d1 and d2;
    g := app.gross(d1,d2);
    select coalesce(-sum(amount),0) into ex from app.cash_entries where type='expense' and app.day(created_at) between d1 and d2;
    select coalesce(sum(amount),0) into inc from app.cash_entries where type='income' and app.day(created_at) between d1 and d2;
    summ := jsonb_build_object('Keuntungan Kotor',g,'Pemasukan Lain',inc,'Biaya Operasional',ex,'Laba Bersih',g+inc-ex,
      'Arus Kas Bersih',(select coalesce(sum(amount),0) from app.cash_entries where type<>'opening' and app.day(created_at) between d1 and d2),
      'Piutang',(select coalesce(sum(total-returned-paid),0) from app.sales where not void and total-returned>paid),
      'Utang',(select coalesce(sum(total-paid),0) from app.purchases))
      || (select jsonb_object_agg('Saldo '||(x->>'name'), x->'balance') from jsonb_array_elements(app.balances()) x);
  elsif k='audit' then
    select coalesce(jsonb_agg(jsonb_build_object('Tanggal',to_char(a.created_at at time zone 'Asia/Makassar','DD/MM/YYYY HH24:MI'),'Akun',l->>'name','Saldo Awal',(l->>'opening')::bigint,'Masuk',(l->>'in')::bigint,'Keluar',(l->>'out')::bigint,'Saldo Sistem',(l->>'system')::bigint,'Saldo Aktual',(l->>'actual')::bigint,'Selisih',(l->>'diff')::bigint,'Status',a.status,'Pemeriksa',pr.full_name,'Catatan',a.note) order by a.created_at),'[]') into rows
    from app.cash_audits a cross join lateral jsonb_array_elements(a.lines) l join app.profiles pr on pr.id=a.user_id where app.day(a.created_at) between d1 and d2;
    summ := jsonb_build_object('Baris',jsonb_array_length(rows));
  else raise exception 'Laporan tidak dikenal'; end if;
  return jsonb_build_object('rows',rows,'summary',summ,'from',d1,'to',d2);
end $$;

create or replace function public.api_read(action text, payload jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = app, public set jit = off as $$
-- jit off: kompilasi JIT menambah >1 detik pada kueri dashboard yang sebenarnya hanya puluhan milidetik
declare p app.profiles; mgr boolean; d jsonb := coalesce(payload,'{}'); d1 date; d2 date;
begin
  if auth.uid() is null then raise exception 'AUTH: Belum masuk'; end if;
  p := app.me(); mgr := p.role in ('owner','admin');
  d2 := coalesce((d->>'to')::date, app.day(now())); d1 := coalesce((d->>'from')::date, d2-30);
  case action
    when 'pos' then return app.r_pos(p);
    when 'dashboard' then return app.r_dashboard(p,d);
    when 'sales_summary' then return app.r_sales_summary(p,d1,d2);
    when 'sales' then return (select coalesce(jsonb_agg(app.sale_row(s) || jsonb_build_object('items',
          (select coalesce(jsonb_agg(jsonb_build_object('name',i.name,'qty',i.qty) order by i.name),'[]') from app.sale_items i where i.sale_id=s.id))
        order by s.created_at desc),'[]')
      from (select * from app.sales where app.day(created_at) between d1 and d2 and (mgr or cashier_id=p.id) order by created_at desc limit 1000) s);
    when 'sale' then
      return (select app.sale_row(s) || jsonb_build_object('subtotal',s.subtotal,'change',s.change,'tendered',s.tendered,'note',s.note,'dp_pct',s.dp_pct,
        'items',(select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'unit_name',i.unit_name,'qty',i.qty,'price',i.price,'line_total',i.line_total,'returned_qty',i.returned_qty)) from app.sale_items i where i.sale_id=s.id),
        'payments',(select coalesce(jsonb_agg(jsonb_build_object('method',method,'amount',amount,'created_at',created_at,'proof_path',proof_path) order by created_at),'[]') from app.sale_payments where sale_id=s.id),
        'phone',(select phone from app.customers where id=s.customer_id))
        from app.sales s where s.id=(d->>'id')::uuid and (mgr or s.cashier_id=p.id));
    when 'approval' then return (select jsonb_build_object('status',status,'note',note) from app.approvals where id=(d->>'id')::uuid and (p.role='owner' or requested_by=p.id));
    when 'approvals' then return jsonb_build_object(
      'items',(select coalesce(jsonb_agg(x order by x.created_at desc),'[]') from (select a.id,a.action,a.summary,a.reason,a.status,a.created_at,a.note,pr.full_name requester from app.approvals a join app.profiles pr on pr.id=a.requested_by where p.role='owner' or a.requested_by=p.id order by a.created_at desc limit 100) x),
      'reviews',(select coalesce(jsonb_agg(x),'[]') from (select r.id,r.reason,r.payload->>'number' number,r.created_at,pr.full_name requester from app.sync_reviews r join app.profiles pr on pr.id=r.user_id where r.status='open' and p.role='owner') x));
    else null;
  end case;
  if action='partners' then
    return jsonb_build_object(
      'customers',(select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
          'total',(select coalesce(sum(total-returned),0) from app.sales s where s.customer_id=c.id and not void and (mgr or s.cashier_id=p.id)),
          'due',(select coalesce(sum(greatest(total-returned-paid,0)),0) from app.sales s where s.customer_id=c.id and not void and (mgr or s.cashier_id=p.id))) order by c.name),'[]') from app.customers c),
      'suppliers',case when mgr then (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
          'total',(select coalesce(sum(total),0) from app.purchases s where s.supplier_id=c.id),
          'due',(select coalesce(sum(total-paid),0) from app.purchases s where s.supplier_id=c.id)) order by c.name),'[]') from app.suppliers c) else '[]'::jsonb end);
  elsif action='partner_history' then
    if d->>'type'='supplier' then
      if not mgr then raise exception 'AKSES: Ditolak'; end if;
      return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'number',number,'created_at',created_at,'total',total,'paid',paid,'due',total-paid) order by created_at desc),'[]') from app.purchases where supplier_id=(d->>'id')::uuid);
    end if;
    return (select coalesce(jsonb_agg(app.sale_row(s) order by s.created_at desc),'[]') from app.sales s where s.customer_id=(d->>'id')::uuid and (mgr or s.cashier_id=p.id));
  end if;
  if action='review_status' then -- perangkat membersihkan antrean yang sudah diputuskan Owner
    return (select coalesce(jsonb_object_agg(id,status),'{}') from app.sync_reviews
      where user_id=p.id and id in (select value::uuid from jsonb_array_elements_text(d->'ids')));
  end if;
  if action='report' then
    if not mgr then raise exception 'AKSES: Ditolak'; end if; return app.r_report(p,d);
  end if;
  if not mgr then raise exception 'AKSES: Ditolak'; end if;
  case action
    when 'stock_summary' then return app.r_stock_summary();
    when 'stock_export' then return app.r_stock_export();
    when 'stock' then return jsonb_build_object(
      'costs',(select coalesce(jsonb_object_agg(product_id,avg_cost),'{}') from app.product_costs),
      'purchases',(select coalesce(jsonb_agg(x),'[]') from (select b.id,b.number,b.date,b.total,b.paid,b.total-b.paid due,s.name supplier,b.proof_path from app.purchases b join app.suppliers s on s.id=b.supplier_id order by b.created_at desc limit 200) x),
      'suppliers',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name),'[]') from app.suppliers s where not coalesce((to_jsonb(s)->>'archived')::boolean,false)),
      'movements',(select coalesce(jsonb_agg(x),'[]') from (select m.id,pr.name,m.qty,app.pcs_size(pr) size,coalesce((to_jsonb(m)->>'skip_stock')::boolean,false) skip,m.type,m.note,m.created_at from app.stock_movements m join app.products pr on pr.id=m.product_id order by m.id desc limit 200) x));
    when 'finance' then return jsonb_build_object(
      'accounts',app.balances(),
      'entries',(select coalesce(jsonb_agg(x),'[]') from (select e.id,a.name account,e.amount,e.type,e.note,e.created_at,e.proof_path from app.cash_entries e join app.accounts a on a.id=e.account_id where app.day(e.created_at) between d1 and d2 order by e.created_at desc limit 300) x),
      'audits',(select coalesce(jsonb_agg(x),'[]') from (select a.*, pr.full_name by from app.cash_audits a join app.profiles pr on pr.id=a.user_id order by a.created_at desc limit 30) x));
    when 'users' then perform app.need('owner'); return (select jsonb_agg(to_jsonb(x) order by x.created_at) from app.profiles x);
    when 'logs' then perform app.need('owner'); return (select coalesce(jsonb_agg(x),'[]') from (select l.id,l.action,l.detail,l.data,l.created_at,pr.full_name who from app.audit_logs l left join app.profiles pr on pr.id=l.user_id order by l.id desc limit 300) x);
    else raise exception 'Aksi baca tidak dikenal';
  end case;
end $$;

-- Hak eksekusi: hanya dua pintu ini yang bisa dipanggil pengguna yang sudah masuk
revoke all on schema app from public;
revoke all on all functions in schema app from public;
revoke all on function public.api_read(text,jsonb) from public;
revoke all on function public.api_write(text,jsonb,uuid) from public;
do $$ begin
  if exists(select 1 from pg_roles where rolname='anon') then
    revoke all on function public.api_read(text,jsonb) from anon;
    revoke all on function public.api_write(text,jsonb,uuid) from anon;
  end if;
  if exists(select 1 from pg_roles where rolname='authenticated') then
    grant execute on function public.api_read(text,jsonb) to authenticated;
    grant execute on function public.api_write(text,jsonb,uuid) to authenticated;
  end if;
end $$;
