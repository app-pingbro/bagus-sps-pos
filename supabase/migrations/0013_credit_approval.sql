-- Saklar persetujuan Owner untuk DP dan Bayar Nanti (bawaan: aktif). Aman untuk data lama.
alter table app.settings add column if not exists credit_approval boolean not null default true;

create or replace function app.w_credit_approval(d jsonb) returns jsonb language plpgsql as $$
declare old boolean; v boolean := (d->>'active')::boolean;
begin
  if v is null then raise exception 'Pilihan tidak valid'; end if;
  select credit_approval into old from app.settings where id=1 for update;
  if old is distinct from v then
    update app.settings set credit_approval=v where id=1;
    perform app.log('pengaturan', 'Persetujuan Owner untuk DP & Bayar Nanti: '||case when v then 'Aktif' else 'Nonaktif' end,
      jsonb_build_object('sebelum',old,'sesudah',v));
  end if;
  return '{"ok":true}';
end $$;
revoke all on function app.w_credit_approval(jsonb) from public;


create or replace function app.sale_issues(s jsonb) returns text[] language plpgsql stable as $$
declare st app.settings; it jsonb; u app.product_units; sub bigint:=0; disc bigint; tot bigint; paid bigint; res text[]:='{}'; price bigint; ok boolean;
begin
  select * into st from app.settings;
  for it in select * from jsonb_array_elements(s->'items') loop
    select * into u from app.product_units where id=(it->>'unit_id')::uuid;
    if u.id is null then raise exception 'Satuan barang tidak ditemukan'; end if;
    price := (it->>'price')::bigint;
    if price < 0 then raise exception 'Harga tidak valid'; end if;
    ok := price in (u.price_retail, u.price_wholesale) or exists(
      select 1 from app.price_history h where h.unit_id=u.id and h.replaced_at > now()-interval '96 hours'
        and price in (h.price_retail,h.price_wholesale));
    if not ok then res := res || format('Harga manual %s', app.rp(price)); end if;
    sub := sub + round((it->>'qty')::numeric * price);
  end loop;
  disc := coalesce((s->>'discount')::bigint,0);
  if disc < 0 or disc > sub then raise exception 'Diskon tidak valid'; end if;
  tot := sub - disc;
  if disc > 0 and disc > sub * st.discount_limit_pct / 100 then
    res := res || format('Diskon %s di atas batas %s%%', app.rp(disc), st.discount_limit_pct); end if;
  select coalesce(sum((x->>'amount')::bigint),0) into paid from jsonb_array_elements(coalesce(s->'payments','[]')) x;
  -- DP dan Bayar Nanti mengikuti saklar Owner; diskon dan harga manual tetap seperti semula
  if paid < tot and st.credit_approval then
    res := res || (case when paid = 0 then format('Bayar Nanti %s tanpa DP', app.rp(tot))
      else format('DP %s dari %s', app.rp(paid), app.rp(tot)) end
      || case when paid < tot * st.min_dp_pct / 100 then format(' (di bawah DP minimum %s%%)', st.min_dp_pct) else '' end);
  end if;
  return res;
end $$;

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
    when 'credit_approval' then perform app.need('owner'); return app.w_credit_approval(d);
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
        'phone',(select phone from app.customers where id=s.customer_id),
        'approved_by',(select o.full_name from app.approvals a join app.profiles o on o.id=a.decided_by where a.id=s.approval_id),
        'owner_handled',exists(select 1 from app.profiles o where o.id=s.cashier_id and o.role='owner') or exists(select 1 from app.sync_reviews r where r.id=s.id and r.status='accepted'))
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
