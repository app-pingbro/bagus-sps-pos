-- Logika tulis. Semua fungsi internal ada di skema app.
create or replace function app.me() returns app.profiles language plpgsql stable as $$
declare p app.profiles;
begin
  select * into p from app.profiles where id = auth.uid();
  if p.id is null then raise exception 'AUTH: Akun tidak terdaftar'; end if;
  if not p.active then raise exception 'NONAKTIF: Akun dinonaktifkan'; end if;
  return p;
end $$;

create or replace function app.need(variadic roles text[]) returns app.profiles language plpgsql stable as $$
declare p app.profiles := app.me();
begin
  if not (p.role = any(roles)) then raise exception 'AKSES: Anda tidak berhak melakukan tindakan ini'; end if;
  return p;
end $$;

create or replace function app.log(act text, det text, dat jsonb default null) returns void language sql as
$$ insert into app.audit_logs(user_id,action,detail,data) values(auth.uid(),act,det,dat) $$;

create or replace function app.rp(n bigint) returns text language sql immutable as
$$ select 'Rp' || replace(to_char(n,'FM999,999,999,999,990'),',','.') $$;

-- Sidik jari isi penjualan: persetujuan hanya berlaku bila isinya sama persis
create or replace function app.sale_fingerprint(s jsonb) returns text language sql immutable as $$
  select md5(jsonb_build_object(
    'c', s->>'customer_id',
    'd', coalesce((s->>'discount')::numeric,0),
    'p', (select coalesce(sum((x->>'amount')::numeric),0) from jsonb_array_elements(coalesce(s->'payments','[]')) x),
    'i', (select jsonb_agg(jsonb_build_array(x->>'unit_id',(x->>'qty')::numeric::float8,(x->>'price')::numeric::float8) order by x->>'unit_id', x->>'price')
          from jsonb_array_elements(s->'items') x))::text)
$$;

-- Alasan sebuah penjualan butuh persetujuan (kosong = tidak butuh)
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
  if paid < tot and paid < tot * st.min_dp_pct / 100 then
    res := res || format('Dibayar %s dari %s (di bawah DP minimum %s%%)', app.rp(paid), app.rp(tot), st.min_dp_pct); end if;
  return res;
end $$;

-- Metode bayar harus cocok dengan jenis akun, agar saldo laci/bank/QRIS tidak tercampur
create or replace function app.check_method(m text, acc uuid) returns void language plpgsql stable as $$
begin
  if (select type from app.accounts where id=acc) is distinct from (case m when 'tunai' then 'cash' when 'transfer' then 'bank' when 'qris' then 'qris' end) then
    raise exception 'Metode pembayaran tidak sesuai dengan akun tujuan'; end if;
end $$;

create or replace function app.w_sale(s jsonb) returns jsonb language plpgsql as $$
declare p app.profiles := app.me(); sid uuid := (s->>'id')::uuid; issues text[]; ap app.approvals;
  it jsonb; pay jsonb; u app.product_units; pr app.products; item_id uuid; sub bigint:=0; disc bigint; tot bigint; paid bigint:=0;
  num text := s->>'number'; cust uuid := nullif(s->>'customer_id','')::uuid; amt bigint; ts timestamptz; nstock numeric; warns text[]:='{}';
begin
  if exists(select 1 from app.sales where id=sid) then
    return jsonb_build_object('id',sid,'number',(select number from app.sales where id=sid),'duplicate',true);
  end if;
  if coalesce(jsonb_array_length(s->'items'),0)=0 then raise exception 'Keranjang kosong'; end if;
  if exists(select 1 from jsonb_array_elements(coalesce(s->'payments','[]')) x where (x->>'amount')::bigint < 0) then raise exception 'Nominal pembayaran tidak valid'; end if;
  issues := app.sale_issues(s);
  if array_length(issues,1) > 0 and p.role <> 'owner' then
    select * into ap from app.approvals where id=nullif(s->>'approval_id','')::uuid for update;
    if ap.id is null or ap.status <> 'approved' or ap.requested_by <> p.id or ap.fingerprint <> app.sale_fingerprint(s) then
      raise exception 'BUTUH_PERSETUJUAN: %', array_to_string(issues,'; ');
    end if;
    update app.approvals set status='used' where id=ap.id;
  end if;

  for it in select * from jsonb_array_elements(s->'items') loop
    if (it->>'qty')::numeric <= 0 then raise exception 'Jumlah barang harus lebih dari 0'; end if;
    sub := sub + round((it->>'qty')::numeric * (it->>'price')::bigint);
  end loop;
  disc := coalesce((s->>'discount')::bigint,0); tot := sub-disc;
  select coalesce(sum((x->>'amount')::bigint),0) into paid from jsonb_array_elements(coalesce(s->'payments','[]')) x;
  if paid > tot then raise exception 'Pembayaran melebihi total'; end if;
  if paid < tot and cust is null then raise exception 'DP dan kredit wajib memilih pelanggan terdaftar'; end if;
  ts := least(coalesce((s->>'created_at')::timestamptz, now()), now());
  if exists(select 1 from app.sales where number=num) then num := num || '-' || left(sid::text,4); end if;

  insert into app.sales(id,number,device_code,cashier_id,customer_id,price_type,subtotal,discount,total,paid,change,tendered,dp_pct,method,note,approval_id,created_at)
  values(sid,num,s->>'device_code',p.id,cust,coalesce(s->>'price_type','eceran'),sub,disc,tot,paid,
    greatest(coalesce((s->>'tendered')::bigint,paid)-paid,0), coalesce((s->>'tendered')::bigint,paid),
    case when tot=0 then 100 else round(paid*100.0/tot,1) end,
    coalesce(s->>'method','tunai'), coalesce(s->>'note',''), ap.id, ts);

  for it in select * from jsonb_array_elements(s->'items') loop
    select * into u from app.product_units where id=(it->>'unit_id')::uuid;
    select * into pr from app.products where id=u.product_id;
    insert into app.sale_items(sale_id,product_id,name,unit_name,factor,qty,price,line_total)
    values(sid,pr.id,pr.name,u.name,u.factor,(it->>'qty')::numeric,(it->>'price')::bigint,round((it->>'qty')::numeric*(it->>'price')::bigint))
    returning id into item_id;
    insert into app.sale_item_costs(item_id,cost_base) values(item_id, coalesce((select avg_cost from app.product_costs where product_id=pr.id),0));
    insert into app.stock_movements(product_id,qty,type,ref_id,note,user_id,created_at)
    values(pr.id, -round((it->>'qty')::numeric*u.factor,3), 'penjualan', sid, num, p.id, ts);
    select qty into nstock from app.product_stock where product_id=pr.id;
    if nstock < 0 then warns := warns || format('Stok %s menjadi %s %s', pr.name, nstock::float8, pr.base_unit); end if;
  end loop;

  for pay in select * from jsonb_array_elements(coalesce(s->'payments','[]')) loop
    amt := (pay->>'amount')::bigint;
    if amt <= 0 then continue; end if;
    perform app.check_method(pay->>'method',(pay->>'account_id')::uuid);
    insert into app.sale_payments(sale_id,method,account_id,amount,proof_path,created_at)
      values(sid,pay->>'method',(pay->>'account_id')::uuid,amt,pay->>'proof_path',ts);
    insert into app.cash_entries(account_id,amount,type,ref_id,note,proof_path,user_id,created_at)
      values((pay->>'account_id')::uuid,amt,'sale',sid,num,pay->>'proof_path',p.id,ts);
  end loop;
  perform app.log('penjualan', num||' '||app.rp(tot), jsonb_build_object('diskon',disc,'persetujuan',ap.id));
  return jsonb_build_object('id',sid,'number',num,'warnings',to_jsonb(warns));
end $$;

create or replace function app.w_void(d jsonb) returns jsonb language plpgsql as $$
declare s app.sales; e record;
begin
  select * into s from app.sales where id=(d->>'sale_id')::uuid for update;
  if s.id is null then raise exception 'Transaksi belum ada di server'; end if;
  if s.void then raise exception 'Transaksi sudah dibatalkan'; end if;
  if s.has_return then raise exception 'Transaksi yang sudah diretur tidak bisa dibatalkan'; end if;
  update app.sales set void=true where id=s.id;
  insert into app.stock_movements(product_id,qty,type,ref_id,note,user_id)
    select product_id, -qty, 'pembatalan', s.id, s.number, auth.uid() from app.stock_movements where ref_id=s.id and type='penjualan';
  for e in select account_id, sum(amount) a from app.cash_entries where ref_id=s.id group by account_id loop
    if e.a <> 0 then insert into app.cash_entries(account_id,amount,type,ref_id,note,user_id)
      values(e.account_id,-e.a,'reversal',s.id,'Batal '||s.number,auth.uid()); end if;
  end loop;
  perform app.log('pembatalan', s.number, d);
  return jsonb_build_object('ok',true);
end $$;

create or replace function app.w_return(d jsonb) returns jsonb language plpgsql as $$
declare s app.sales; l jsonb; i app.sale_items; q numeric; val numeric:=0; v bigint; refund bigint; acc uuid := nullif(d->>'account_id','')::uuid; restock boolean;
begin
  select * into s from app.sales where id=(d->>'sale_id')::uuid for update;
  if s.id is null or s.void then raise exception 'Transaksi tidak bisa diretur'; end if;
  for l in select * from jsonb_array_elements(d->'lines') loop
    select * into i from app.sale_items where id=(l->>'item_id')::uuid and sale_id=s.id for update;
    q := (l->>'qty')::numeric; restock := coalesce((l->>'restock')::boolean,true);
    if i.id is null or q <= 0 or i.returned_qty + q > i.qty then raise exception 'Jumlah retur tidak valid'; end if;
    update app.sale_items set returned_qty=returned_qty+q where id=i.id;
    val := val + q * i.price * s.total / nullif(s.subtotal,0);
    if restock then
      update app.sale_item_costs set restocked_qty=restocked_qty+q where item_id=i.id;
      insert into app.stock_movements(product_id,qty,type,ref_id,note,user_id)
        values(i.product_id, round(q*i.factor,3),'retur',s.id,s.number,auth.uid());
    end if;
  end loop;
  v := least(round(coalesce(val,0))::bigint, s.total - s.returned);
  if d->>'mode' = 'uang' then refund := least(v, s.paid);
  else refund := greatest(s.paid - (s.total - s.returned - v), 0); end if;
  if refund > 0 then
    if acc is null then raise exception 'Pilih akun pengembalian uang'; end if;
    insert into app.cash_entries(account_id,amount,type,ref_id,note,user_id) values(acc,-refund,'refund',s.id,'Retur '||s.number,auth.uid());
  end if;
  update app.sales set returned=returned+v, paid=paid-refund, has_return=true where id=s.id;
  insert into app.sale_returns(sale_id,value,refunded,detail,reason,user_id) values(s.id,v,refund,d->'lines',d->>'reason',auth.uid());
  perform app.log('retur', s.number||' '||app.rp(v), d);
  return jsonb_build_object('value',v,'refunded',refund);
end $$;

create or replace function app.w_cash(d jsonb) returns jsonb language plpgsql as $$
declare amt bigint := (d->>'amount')::bigint; k text := d->>'kind'; acc uuid := (d->>'account_id')::uuid; tid uuid := gen_random_uuid(); fee bigint := coalesce((d->>'fee')::bigint,0);
begin
  if k <> 'adjustment' and coalesce(amt,0) <= 0 then raise exception 'Nominal harus lebih dari 0'; end if;
  if coalesce(trim(d->>'note'),'')='' then raise exception 'Keterangan wajib diisi'; end if;
  if k='income' or k='opening' then
    insert into app.cash_entries(account_id,amount,type,note,proof_path,user_id) values(acc,amt,k,d->>'note',d->>'proof_path',auth.uid());
  elsif k='expense' then
    insert into app.cash_entries(account_id,amount,type,category_id,note,proof_path,user_id)
      values(acc,-amt,'expense',(d->>'category_id')::uuid,d->>'note',d->>'proof_path',auth.uid());
  elsif k='transfer' then
    if acc = (d->>'to_account_id')::uuid then raise exception 'Akun asal dan tujuan sama'; end if;
    insert into app.cash_entries(account_id,amount,type,ref_id,note,proof_path,user_id) values
      (acc,-amt,'transfer',tid,d->>'note',d->>'proof_path',auth.uid()),
      ((d->>'to_account_id')::uuid,amt,'transfer',tid,d->>'note',d->>'proof_path',auth.uid());
    if fee>0 then insert into app.cash_entries(account_id,amount,type,category_id,ref_id,note,user_id)
      values(acc,-fee,'expense',(select id from app.expense_categories where name='Biaya Bank/QRIS'),tid,'Potongan biaya: '||(d->>'note'),auth.uid()); end if;
  elsif k='adjustment' then
    if coalesce(amt,0)=0 then raise exception 'Nominal penyesuaian tidak boleh 0'; end if;
    insert into app.cash_entries(account_id,amount,type,note,user_id) values(acc,amt,'adjustment',d->>'note',auth.uid());
  else raise exception 'Jenis kas tidak dikenal'; end if;
  perform app.log('kas_'||k, app.rp(amt)||' '||(d->>'note'), d);
  return jsonb_build_object('ok',true);
end $$;

create or replace function app.summary_of(act text, d jsonb) returns text language sql stable as $$
  select case act
    when 'void' then 'Batalkan transaksi '||coalesce((select number||' ('||app.rp(total)||')' from app.sales where id=(d->>'sale_id')::uuid),'')
    when 'return' then 'Retur transaksi '||coalesce((select number from app.sales where id=(d->>'sale_id')::uuid),'')
    when 'cash' then case d->>'kind' when 'expense' then 'Pengeluaran ' else 'Penyesuaian saldo ' end || app.rp((d->>'amount')::bigint)
    else act end
$$;

create or replace function app.ask(act text, d jsonb) returns jsonb language plpgsql as $$
declare i uuid;
begin
  -- batal/retur yang sama dan masih menunggu tidak diajukan dua kali (mencegah retur ganda)
  if act in ('void','return') then
    select id into i from app.approvals where status='pending' and action=act and requested_by=auth.uid()
      and payload->>'sale_id'=d->>'sale_id' and (act='void' or payload->'lines'=d->'lines') limit 1;
    if i is not null then return jsonb_build_object('pending',true,'approval_id',i); end if;
  end if;
  insert into app.approvals(action,payload,summary,reason,requested_by)
  values(act,d,app.summary_of(act,d),coalesce(d->>'reason',d->>'note',''),auth.uid()) returning id into i;
  perform app.log('pengajuan', app.summary_of(act,d), d);
  return jsonb_build_object('pending',true,'approval_id',i);
end $$;

create or replace function app.w_sale_approval(d jsonb) returns jsonb language plpgsql as $$
declare issues text[] := app.sale_issues(d->'sale'); i uuid;
begin
  if coalesce(array_length(issues,1),0)=0 then raise exception 'Transaksi ini tidak memerlukan persetujuan'; end if;
  insert into app.approvals(action,payload,fingerprint,summary,reason,requested_by)
  values('sale',d->'sale',app.sale_fingerprint(d->'sale'),array_to_string(issues,'; '),coalesce(d->>'reason',''),auth.uid()) returning id into i;
  perform app.log('pengajuan', array_to_string(issues,'; '), d);
  return jsonb_build_object('approval_id',i);
end $$;

create or replace function app.w_decide(d jsonb) returns jsonb language plpgsql as $$
declare a app.approvals; ok boolean := (d->>'approve')::boolean;
begin
  select * into a from app.approvals where id=(d->>'id')::uuid for update;
  if a.id is null or a.status <> 'pending' then raise exception 'Pengajuan sudah diputuskan'; end if;
  update app.approvals set status=case when ok then 'approved' else 'rejected' end, decided_by=auth.uid(), decided_at=now(), note=d->>'note' where id=a.id;
  if ok and a.action='void' then perform app.w_void(a.payload);
  elsif ok and a.action='return' then perform app.w_return(a.payload);
  elsif ok and a.action='cash' then perform app.w_cash(a.payload);
  end if;
  perform app.log(case when ok then 'disetujui' else 'ditolak' end, a.summary, jsonb_build_object('id',a.id,'pengaju',a.requested_by));
  return jsonb_build_object('ok',true);
end $$;

create or replace function app.w_product(d jsonb) returns jsonb language plpgsql as $$
declare pid uuid := coalesce(nullif(d->>'id','')::uuid, gen_random_uuid()); u jsonb; uid_ uuid; old app.product_units; keep uuid[]:='{}'; isnew boolean; n int:=0;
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
  end if;
  perform app.log(case when isnew then 'produk_baru' else 'produk_ubah' end, d->>'name');
  return jsonb_build_object('id',pid);
end $$;

create or replace function app.w_purchase(d jsonb) returns jsonb language plpgsql as $$
declare pid uuid := gen_random_uuid(); l jsonb; u app.product_units; pr app.products; q numeric; tot bigint:=0; paid bigint:=coalesce((d->>'paid')::bigint,0); cur numeric; avg_ numeric; base numeric; num text;
begin
  if coalesce(jsonb_array_length(d->'lines'),0)=0 then raise exception 'Barang pembelian belum diisi'; end if;
  num := coalesce(nullif(trim(d->>'number'),''), 'BL-'||to_char(now() at time zone 'Asia/Makassar','YYMMDD-HH24MISS'));
  for l in select * from jsonb_array_elements(d->'lines') loop
    if (l->>'qty')::numeric<=0 or (l->>'price')::bigint<0 then raise exception 'Jumlah/harga pembelian tidak valid'; end if;
    tot := tot + round((l->>'qty')::numeric*(l->>'price')::bigint); end loop;
  if paid<0 or paid>tot then raise exception 'Pembayaran melebihi total'; end if;
  insert into app.purchases(id,number,supplier_id,date,total,paid,note,proof_path,user_id)
  values(pid,num,(d->>'supplier_id')::uuid,coalesce((d->>'date')::date,(now() at time zone 'Asia/Makassar')::date),tot,paid,coalesce(d->>'note',''),d->>'proof_path',auth.uid());
  for l in select * from jsonb_array_elements(d->'lines') loop
    select * into u from app.product_units where id=(l->>'unit_id')::uuid;
    select * into pr from app.products where id=u.product_id;
    q := (l->>'qty')::numeric; base := q*u.factor;
    select avg_cost into avg_ from app.product_costs where product_id=pr.id for update;
    select greatest(qty,0) into cur from app.product_stock where product_id=pr.id;
    avg_ := (coalesce(cur,0)*coalesce(avg_,0) + q*(l->>'price')::bigint) / nullif(coalesce(cur,0)+base,0);
    insert into app.product_costs values(pr.id,avg_) on conflict(product_id) do update set avg_cost=excluded.avg_cost;
    insert into app.purchase_items(purchase_id,product_id,name,unit_name,factor,qty,price) values(pid,pr.id,pr.name,u.name,u.factor,q,(l->>'price')::bigint);
    insert into app.stock_movements(product_id,qty,type,ref_id,note,user_id) values(pr.id,round(base,3),'pembelian',pid,num,auth.uid());
  end loop;
  if paid>0 then
    insert into app.purchase_payments(purchase_id,account_id,amount) values(pid,(d->>'account_id')::uuid,paid);
    insert into app.cash_entries(account_id,amount,type,ref_id,note,proof_path,user_id) values((d->>'account_id')::uuid,-paid,'purchase',pid,num,d->>'proof_path',auth.uid());
  end if;
  perform app.log('pembelian', num||' '||app.rp(tot));
  return jsonb_build_object('id',pid,'number',num);
end $$;

create or replace function app.w_settle(d jsonb) returns jsonb language plpgsql as $$
declare amt bigint := (d->>'amount')::bigint; acc uuid := (d->>'account_id')::uuid; s app.sales; b app.purchases;
begin
  if coalesce(amt,0)<=0 then raise exception 'Nominal harus lebih dari 0'; end if;
  if d->>'kind'='piutang' then
    select * into s from app.sales where id=(d->>'ref_id')::uuid for update;
    if s.id is null or s.void or amt > s.total-s.returned-s.paid then raise exception 'Nominal melebihi sisa tagihan'; end if;
    perform app.check_method(d->>'method',acc);
    update app.sales set paid=paid+amt where id=s.id;
    insert into app.sale_payments(sale_id,method,account_id,amount,proof_path) values(s.id,d->>'method',acc,amt,d->>'proof_path');
    insert into app.cash_entries(account_id,amount,type,ref_id,note,proof_path,user_id) values(acc,amt,'receivable',s.id,'Pelunasan '||s.number,d->>'proof_path',auth.uid());
    perform app.log('pelunasan_piutang', s.number||' '||app.rp(amt));
  else
    select * into b from app.purchases where id=(d->>'ref_id')::uuid for update;
    if b.id is null or amt > b.total-b.paid then raise exception 'Nominal melebihi sisa hutang'; end if;
    update app.purchases set paid=paid+amt where id=b.id;
    insert into app.purchase_payments(purchase_id,account_id,amount) values(b.id,acc,amt);
    insert into app.cash_entries(account_id,amount,type,ref_id,note,proof_path,user_id) values(acc,-amt,'debt',b.id,'Bayar hutang '||b.number,d->>'proof_path',auth.uid());
    perform app.log('bayar_hutang', b.number||' '||app.rp(amt));
  end if;
  return jsonb_build_object('ok',true);
end $$;

create or replace function app.w_stock(d jsonb) returns jsonb language plpgsql as $$
declare l jsonb; cur numeric; diff numeric; out_ jsonb:='[]';
begin
  if d->>'kind'='opname' then
    for l in select * from jsonb_array_elements(d->'lines') loop
      select qty into cur from app.product_stock where product_id=(l->>'product_id')::uuid for update;
      diff := (l->>'actual')::numeric - coalesce(cur,0);
      out_ := out_ || jsonb_build_object('product_id',l->>'product_id','system',cur,'actual',(l->>'actual')::numeric,'diff',diff);
      if diff<>0 then insert into app.stock_movements(product_id,qty,type,note,user_id) values((l->>'product_id')::uuid,diff,'opname',coalesce(d->>'note','Stock opname'),auth.uid()); end if;
    end loop;
    insert into app.stock_opnames(lines,note,user_id) values(out_,d->>'note',auth.uid());
  else
    if coalesce(trim(d->>'note'),'')='' then raise exception 'Alasan wajib diisi'; end if;
    if coalesce((d->>'qty')::numeric,0)=0 then raise exception 'Jumlah tidak boleh 0'; end if;
    insert into app.stock_movements(product_id,qty,type,note,user_id)
    values((d->>'product_id')::uuid,(d->>'qty')::numeric,d->>'kind',d->>'note',auth.uid());
  end if;
  perform app.log('stok_'||(d->>'kind'), coalesce(d->>'note',''), d);
  return jsonb_build_object('ok',true);
end $$;

create or replace function app.w_partner(d jsonb) returns jsonb language plpgsql as $$
declare i uuid := coalesce(nullif(d->>'id','')::uuid, gen_random_uuid());
begin
  if coalesce(trim(d->>'name'),'')='' then raise exception 'Nama wajib diisi'; end if;
  if d->>'type'='supplier' then
    insert into app.suppliers(id,name,phone,address,email) values(i,d->>'name',coalesce(d->>'phone',''),coalesce(d->>'address',''),coalesce(d->>'email',''))
    on conflict(id) do update set name=excluded.name,phone=excluded.phone,address=excluded.address,email=excluded.email;
  else
    -- Kasir hanya boleh menambah, tidak mengubah
    if (app.me()).role='cashier' and exists(select 1 from app.customers where id=i) then raise exception 'AKSES: Kasir tidak bisa mengubah pelanggan'; end if;
    insert into app.customers(id,name,phone,address,email,price_type) values(i,d->>'name',coalesce(d->>'phone',''),coalesce(d->>'address',''),coalesce(d->>'email',''),
      case when (app.me()).role='cashier' then 'eceran' else coalesce(d->>'price_type','eceran') end)
    on conflict(id) do update set name=excluded.name,phone=excluded.phone,address=excluded.address,email=excluded.email,price_type=excluded.price_type;
  end if;
  return jsonb_build_object('id',i);
end $$;

create or replace function app.w_audit(d jsonb) returns jsonb language plpgsql as $$
declare l jsonb; sys bigint; diff bigint:=0; out_ jsonb:='[]'; cut timestamptz := least(coalesce((d->>'cutoff')::timestamptz,now()),now()); frm date := (d->>'from')::date; i uuid; act bigint; a app.accounts; op bigint; inn bigint; outg bigint; start_ timestamptz;
begin
  start_ := (frm::timestamp at time zone 'Asia/Makassar');
  for l in select * from jsonb_array_elements(d->'lines') loop
    select * into a from app.accounts where id=(l->>'account_id')::uuid;
    select coalesce(sum(amount),0) into op from app.cash_entries where account_id=a.id and created_at<start_;
    select coalesce(sum(amount) filter (where amount>0),0), coalesce(-sum(amount) filter (where amount<0),0) into inn,outg
      from app.cash_entries where account_id=a.id and created_at>=start_ and created_at<=cut;
    sys := op+inn-outg; act := (l->>'actual')::bigint;
    diff := diff + abs(act-sys);
    out_ := out_ || jsonb_build_object('account_id',a.id,'name',a.name,'opening',op,'in',inn,'out',outg,'system',sys,'actual',act,'diff',act-sys);
  end loop;
  insert into app.cash_audits(period_from,cutoff,lines,difference,status,note,proof_path,user_id)
  values(frm,cut,out_,(select sum((x->>'diff')::bigint) from jsonb_array_elements(out_) x),case when diff=0 then 'Sesuai' else 'Perlu Pemeriksaan' end,coalesce(d->>'note',''),d->>'proof_path',auth.uid()) returning id into i;
  perform app.log('audit_kas', case when diff=0 then 'Sesuai' else 'Selisih' end, out_);
  return jsonb_build_object('id',i,'lines',out_);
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
    when 'category' then perform app.need('owner','admin');
      insert into app.categories(name) values(trim(d->>'name')) on conflict do nothing; return '{"ok":true}';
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

-- Satu pintu tulis: idempoten lewat req_id, satu transaksi utuh
create or replace function public.api_write(action text, payload jsonb, req_id uuid)
returns jsonb language plpgsql security definer set search_path = app, public as $$
declare prior app.requests; res jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH: Belum masuk'; end if;
  perform pg_advisory_xact_lock(hashtext(req_id::text));
  select * into prior from app.requests where id=req_id;
  if prior.id is not null then
    if prior.user_id <> auth.uid() then raise exception 'AKSES: req_id tidak valid'; end if;
    return prior.result;
  end if;
  res := app.dispatch(action, payload);
  insert into app.requests(id,user_id,result) values(req_id,auth.uid(),res);
  return res;
end $$;
