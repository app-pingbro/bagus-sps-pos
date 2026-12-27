-- Saldo Awal Modal / Kas / Bank dan Import Data Customer.
-- Aman untuk data lama: hanya menambah kolom catatan pelanggan, indeks, dan fungsi. Tidak ada data yang dihapus.
-- Aman dijalankan ulang.
alter table app.customers add column if not exists note text not null default '';
create index if not exists customers_wa_idx on app.customers (app.wa_phone(phone));

create or replace function app.w_cash(d jsonb) returns jsonb language plpgsql as $$
declare amt bigint := (d->>'amount')::bigint; k text := d->>'kind'; acc uuid := (d->>'account_id')::uuid; tid uuid := gen_random_uuid(); fee bigint := coalesce((d->>'fee')::bigint,0);
begin
  if k <> 'adjustment' and coalesce(amt,0) <= 0 then raise exception 'Nominal harus lebih dari 0'; end if;
  if coalesce(trim(d->>'note'),'')='' then raise exception 'Keterangan wajib diisi'; end if;
  if k='opening' and exists(select 1 from app.cash_entries where account_id=acc and type='opening' and amount<>0) then
    raise exception 'Saldo awal akun ini sudah ada. Ubah lewat Cashflow & Laporan → Saldo Awal'; end if;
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

create or replace function app.w_audit(d jsonb) returns jsonb language plpgsql as $$
declare l jsonb; sys bigint; diff bigint:=0; out_ jsonb:='[]'; cut timestamptz := least(coalesce((d->>'cutoff')::timestamptz,now()),now()); frm date := (d->>'from')::date; i uuid; act bigint; a app.accounts; op bigint; inn bigint; outg bigint; start_ timestamptz;
begin
  start_ := (frm::timestamp at time zone 'Asia/Makassar');
  for l in select * from jsonb_array_elements(d->'lines') loop
    select * into a from app.accounts where id=(l->>'account_id')::uuid;
    -- saldo awal yang jatuh di dalam periode tetap dihitung sebagai saldo awal, bukan uang masuk
    select coalesce(sum(amount),0) into op from app.cash_entries where account_id=a.id and (created_at<start_ or (type='opening' and created_at<=cut));
    select coalesce(sum(amount) filter (where amount>0),0), coalesce(-sum(amount) filter (where amount<0),0) into inn,outg
      from app.cash_entries where account_id=a.id and type<>'opening' and created_at>=start_ and created_at<=cut;
    sys := op+inn-outg; act := (l->>'actual')::bigint;
    diff := diff + abs(act-sys);
    out_ := out_ || jsonb_build_object('account_id',a.id,'name',a.name,'opening',op,'in',inn,'out',outg,'system',sys,'actual',act,'diff',act-sys);
  end loop;
  insert into app.cash_audits(period_from,cutoff,lines,difference,status,note,proof_path,user_id)
  values(frm,cut,out_,(select sum((x->>'diff')::bigint) from jsonb_array_elements(out_) x),case when diff=0 then 'Sesuai' else 'Perlu Pemeriksaan' end,coalesce(d->>'note',''),d->>'proof_path',auth.uid()) returning id into i;
  perform app.log('audit_kas', case when diff=0 then 'Sesuai' else 'Selisih' end, out_);
  return jsonb_build_object('id',i,'lines',out_);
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
    insert into app.customers(id,name,phone,address,email,price_type,note) values(i,d->>'name',coalesce(d->>'phone',''),coalesce(d->>'address',''),coalesce(d->>'email',''),
      case when (app.me()).role='cashier' then 'eceran' else coalesce(d->>'price_type','eceran') end, coalesce(d->>'note',''))
    on conflict(id) do update set name=excluded.name,phone=excluded.phone,address=excluded.address,email=excluded.email,price_type=excluded.price_type,
      note=case when d ? 'note' then excluded.note else app.customers.note end;
  end if;
  return jsonb_build_object('id',i);
end $$;

create or replace function app.opening_get() returns jsonb language sql stable as $$
  select jsonb_build_object(
    'date', (select app.day(min(created_at)) from app.cash_entries where type='opening' and amount<>0),
    'first_entry', (select app.day(min(created_at)) from app.cash_entries where type<>'opening'),
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'type',a.type,
        'amount',coalesce((select sum(e.amount) from app.cash_entries e where e.account_id=a.id and e.type='opening'),0)) order by a.sort, a.name),'[]')
      from app.accounts a where a.active or exists(select 1 from app.cash_entries e where e.account_id=a.id and e.type='opening')),
    'history', (select coalesce(jsonb_agg(x),'[]') from (select l.id, l.created_at, pr.full_name who, l.data from app.audit_logs l left join app.profiles pr on pr.id=l.user_id
      where l.action='saldo_awal' order by l.id desc limit 50) x));
$$;

-- Satu baris pembukaan per akun. Perubahan memperbarui baris itu; nilai sebelumnya disimpan di log audit (tidak bisa diubah).
create or replace function app.opening_set(d jsonb) returns jsonb language plpgsql as $$
declare day_ date := (d->>'date')::date; old_day date; first_ date; start_ timestamptz; why text := trim(coalesce(d->>'note',''));
  a app.accounts; amt bigint; before_ bigint; keep uuid; had boolean; changed jsonb := '[]'; rows_ jsonb; total bigint := 0;
begin
  perform pg_advisory_xact_lock(hashtext('saldo_awal'));
  if day_ is null then raise exception 'Tanggal mulai wajib diisi'; end if;
  if day_ > app.day(now()) then raise exception 'Tanggal mulai tidak boleh di masa depan'; end if;
  select app.day(min(created_at)) into first_ from app.cash_entries where type<>'opening';
  if first_ is not null and day_ > first_ then
    raise exception 'Sudah ada transaksi kas sejak %. Pilih tanggal itu atau sebelumnya agar tidak terhitung ganda', to_char(first_,'DD/MM/YYYY'); end if;
  select app.day(min(created_at)) into old_day from app.cash_entries where type='opening' and amount<>0;
  had := old_day is not null;
  start_ := day_::timestamp at time zone 'Asia/Makassar';
  select coalesce(jsonb_agg(to_jsonb(e)),'[]') into rows_ from app.cash_entries e where type='opening';
  for a in select * from app.accounts order by sort, name loop
    select coalesce(sum(amount),0) into before_ from app.cash_entries where account_id=a.id and type='opening';
    select (l->>'amount')::bigint into amt from jsonb_array_elements(d->'lines') l where (l->>'account_id')::uuid=a.id;
    amt := coalesce(amt, before_);
    if amt < 0 then raise exception 'Saldo awal % tidak boleh negatif', a.name; end if;
    total := total + amt;
    if amt <> before_ then changed := changed || jsonb_build_object('account_id',a.id,'name',a.name,'before',before_,'after',amt); end if;
    select id into keep from app.cash_entries where account_id=a.id and type='opening' order by created_at, id limit 1;
    if keep is null then
      if amt > 0 then insert into app.cash_entries(account_id,amount,type,note,user_id,created_at) values(a.id,amt,'opening','Saldo awal modal',auth.uid(),start_); end if;
    else
      update app.cash_entries set amount=0, note='Digabung ke saldo awal', created_at=start_ where account_id=a.id and type='opening' and id<>keep and (amount<>0 or created_at<>start_);
      update app.cash_entries set amount=amt, created_at=start_, note='Saldo awal modal' where id=keep and (amount<>amt or created_at<>start_);
    end if;
  end loop;
  if jsonb_array_length(changed)=0 and old_day is not distinct from day_ then raise exception 'Tidak ada perubahan'; end if;
  if not had and total=0 then raise exception 'Isi minimal satu saldo awal'; end if;
  if had and why='' then raise exception 'Alasan perubahan wajib diisi'; end if;
  perform app.log('saldo_awal', 'Saldo awal per '||to_char(day_,'DD/MM/YYYY')||': '||app.rp(total),
    jsonb_build_object('date_before',old_day,'date_after',day_,'total',total,'lines',changed,'note',why,'rows_before',rows_));
  return jsonb_build_object('total',total);
end $$;

-- Impor pelanggan: dicocokkan lewat nomor WhatsApp. Tidak pernah menghapus; tipe harga, status berhenti WA, dan arsip tidak diubah.
create or replace function app.customer_import(d jsonb) returns jsonb language plpgsql as $$
declare r jsonb; ph text; nm text; addr text; nt text; old app.customers; created int:=0; updated int:=0; skipped int:=0; failed jsonb:='[]'; mode text := coalesce(d->>'mode','skip');
begin
  if mode not in ('skip','update') then raise exception 'Pilihan duplikat tidak dikenal'; end if;
  if coalesce(jsonb_array_length(d->'rows'),0) > 2000 then raise exception 'Maksimal 2.000 baris'; end if;
  perform pg_advisory_xact_lock(hashtext('customer_import'));
  for r in select * from jsonb_array_elements(d->'rows') loop
    begin
      nm := trim(coalesce(r->>'name','')); ph := app.wa_phone(r->>'phone'); addr := trim(coalesce(r->>'address','')); nt := trim(coalesce(r->>'note',''));
      if nm='' then raise exception 'Nama Customer wajib diisi'; end if;
      if ph is null then raise exception 'Nomor WhatsApp kosong atau tidak valid'; end if;
      select * into old from app.customers where app.wa_phone(phone)=ph order by archived, created_at, id limit 1;
      if old.id is null then
        insert into app.customers(name,phone,address,note) values(nm,'0'||substr(ph,3),addr,nt); created := created+1;
      elsif mode='update' then
        update app.customers set name=nm, address=coalesce(nullif(addr,''),address), note=coalesce(nullif(nt,''),note) where id=old.id; updated := updated+1;
      else skipped := skipped+1; end if;
    exception when others then failed := failed || jsonb_build_object('row',r->'row','name',r->>'name','message',sqlerrm);
    end;
  end loop;
  perform app.log('import_pelanggan', created||' baru, '||updated||' diperbarui, '||skipped||' dilewati, '||jsonb_array_length(failed)||' gagal');
  return jsonb_build_object('created',created,'updated',updated,'skipped',skipped,'failed',failed);
end $$;

create or replace function public.owner_tools(action text, payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = app, public as $$
begin
  if auth.uid() is null then raise exception 'AUTH: Belum masuk'; end if;
  case action
    when 'opening_get' then perform app.need('owner'); return app.opening_get();
    when 'opening_set' then perform app.need('owner'); return app.opening_set(coalesce(payload,'{}'));
    when 'customer_import' then perform app.need('owner','admin'); return app.customer_import(coalesce(payload,'{}'));
    else raise exception 'Aksi tidak dikenal';
  end case;
end $$;

revoke all on function app.w_cash(jsonb), app.w_audit(jsonb), app.w_partner(jsonb), app.opening_get(), app.opening_set(jsonb), app.customer_import(jsonb) from public;
revoke all on function public.owner_tools(text,jsonb) from public;
do $$ begin
  if exists(select 1 from pg_roles where rolname='anon') then revoke all on function public.owner_tools(text,jsonb) from anon; end if;
  if exists(select 1 from pg_roles where rolname='authenticated') then grant execute on function public.owner_tools(text,jsonb) to authenticated; end if;
end $$;
