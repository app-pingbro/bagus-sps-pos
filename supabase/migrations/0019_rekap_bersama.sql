-- Semua akun aktif (Owner, Admin, Kasir) membaca seluruh transaksi penjualan toko.
-- Hanya mengganti fungsi BACA. Tidak mengubah tabel, data, RLS, atau aturan batal/retur/pelunasan. Aman dijalankan ulang.
-- Akun tidak aktif atau tanpa profil tetap ditolak (app.me()).

create or replace function app.r_sales_summary(p app.profiles, d1 date, d2 date)
returns jsonb language plpgsql stable as $$
declare mgr boolean := p.role in ('owner','admin'); prof boolean := p.role='owner' or (p.role='admin' and p.can_view_profit);
  res jsonb; omzet bigint; gross bigint; ex bigint;
begin
  select jsonb_build_object(
      'omzet', coalesce(sum(total-returned),0), 'count', count(*),
      'piutang', coalesce(sum(greatest(total-returned-paid,0)),0),
      'piutang_count', count(*) filter (where total-returned>paid))
    into res from app.sales
   where not void and app.day(created_at) between d1 and d2;
  res := res || (select jsonb_build_object(
      'total', count(*),
      'statuses', jsonb_build_object(
        'lunas', count(*) filter (where app.status_of(s)='Lunas'),
        'piutang', count(*) filter (where not s.void and s.total-s.returned>s.paid),
        'batal', count(*) filter (where s.void or s.has_return)),
      'methods', (select coalesce(jsonb_object_agg(method, n),'{}') from (select method, count(*) n from app.sales
          where app.day(created_at) between d1 and d2 group by method) m))
    from app.sales s where app.day(s.created_at) between d1 and d2);
  if mgr then
    res := res || jsonb_build_object('laci', (select coalesce(sum(e.amount),0) from app.cash_entries e
      join app.accounts a on a.id=e.account_id where a.type='cash' and app.day(e.created_at) <= d2));
  end if;
  if prof then
    omzet := (res->>'omzet')::bigint;
    gross := app.gross(d1,d2);
    select coalesce(-sum(amount),0) into ex from app.cash_entries where type='expense' and app.day(created_at) between d1 and d2;
    res := res || jsonb_build_object('hpp', omzet-gross, 'expense', ex, 'net_profit', gross-ex);
  end if;
  return res;
end $$;

create or replace function app.r_dashboard(p app.profiles, d jsonb) returns jsonb language plpgsql stable as $$
declare d2 date := coalesce((d->>'to')::date, app.day(now())); d1 date := coalesce((d->>'from')::date, app.day(now()));
  prof boolean := p.role='owner' or (p.role='admin' and p.can_view_profit); mgr boolean := p.role in ('owner','admin');
  len int; res jsonb; rev bigint; cnt int; prev bigint;
begin
  len := d2-d1+1;
  select coalesce(sum(total-returned),0), count(*) into rev,cnt from app.sales where not void and app.day(created_at) between d1 and d2;
  select coalesce(sum(total-returned),0) into prev from app.sales where not void and app.day(created_at) between d1-len and d1-1;
  res := jsonb_build_object('revenue',rev,'count',cnt,'previous',prev,
    'recent',(select coalesce(jsonb_agg(app.sale_row(s) order by s.created_at desc),'[]') from (select * from app.sales order by created_at desc limit 6) s));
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
      from (select * from app.sales where app.day(created_at) between d1 and d2 order by created_at desc limit 1000) s);
    when 'sale' then
      return (select app.sale_row(s) || jsonb_build_object('subtotal',s.subtotal,'change',s.change,'tendered',s.tendered,'note',s.note,'dp_pct',s.dp_pct,
        'items',(select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'unit_name',i.unit_name,'qty',i.qty,'price',i.price,'line_total',i.line_total,'returned_qty',i.returned_qty)) from app.sale_items i where i.sale_id=s.id),
        'payments',(select coalesce(jsonb_agg(jsonb_build_object('method',method,'amount',amount,'created_at',created_at,'proof_path',proof_path) order by created_at),'[]') from app.sale_payments where sale_id=s.id),
        'phone',(select phone from app.customers where id=s.customer_id),
        'approved_by',(select o.full_name from app.approvals a join app.profiles o on o.id=a.decided_by where a.id=s.approval_id),
        'owner_handled',exists(select 1 from app.profiles o where o.id=s.cashier_id and o.role='owner') or exists(select 1 from app.sync_reviews r where r.id=s.id and r.status='accepted'))
        from app.sales s where s.id=(d->>'id')::uuid);
    when 'approval' then return (select jsonb_build_object('status',status,'note',note) from app.approvals where id=(d->>'id')::uuid and (p.role='owner' or requested_by=p.id));
    when 'approvals' then return jsonb_build_object(
      'items',(select coalesce(jsonb_agg(x order by x.created_at desc),'[]') from (select a.id,a.action,a.summary,a.reason,a.status,a.created_at,a.note,pr.full_name requester from app.approvals a join app.profiles pr on pr.id=a.requested_by where p.role='owner' or a.requested_by=p.id order by a.created_at desc limit 100) x),
      'reviews',(select coalesce(jsonb_agg(x),'[]') from (select r.id,r.reason,r.payload->>'number' number,r.created_at,pr.full_name requester from app.sync_reviews r join app.profiles pr on pr.id=r.user_id where r.status='open' and p.role='owner') x));
    else null;
  end case;
  if action='partners' then
    return jsonb_build_object(
      'customers',(select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
          'total',(select coalesce(sum(total-returned),0) from app.sales s where s.customer_id=c.id and not void),
          'due',(select coalesce(sum(greatest(total-returned-paid,0)),0) from app.sales s where s.customer_id=c.id and not void)) order by c.name),'[]') from app.customers c),
      'suppliers',case when mgr then (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
          'total',(select coalesce(sum(total),0) from app.purchases s where s.supplier_id=c.id),
          'due',(select coalesce(sum(total-paid),0) from app.purchases s where s.supplier_id=c.id)) order by c.name),'[]') from app.suppliers c) else '[]'::jsonb end);
  elsif action='partner_history' then
    if d->>'type'='supplier' then
      if not mgr then raise exception 'AKSES: Ditolak'; end if;
      return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'number',number,'created_at',created_at,'total',total,'paid',paid,'due',total-paid) order by created_at desc),'[]') from app.purchases where supplier_id=(d->>'id')::uuid);
    end if;
    return (select coalesce(jsonb_agg(app.sale_row(s) order by s.created_at desc),'[]') from app.sales s where s.customer_id=(d->>'id')::uuid);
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
