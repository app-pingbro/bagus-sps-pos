-- Notifikasi invoice WhatsApp: antrean, saklar, template, riwayat. Aman dijalankan ulang, tidak mengubah data lama.
alter table app.customers add column if not exists wa_optout boolean not null default false;

create table if not exists app.wa_config(
  id int primary key default 1 check (id = 1),
  active boolean not null default false,
  send_invoice boolean not null default true,
  send_payment boolean not null default true,
  tpl_invoice text,
  tpl_payment text,
  cron_key text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  last_run timestamptz);
insert into app.wa_config(id) values (1) on conflict do nothing;

create table if not exists app.wa_queue(
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('invoice','pelunasan')),
  sale_id uuid not null references app.sales,
  payment_id uuid,
  phone text not null,
  name text not null default '',
  message text not null,
  status text not null default 'antri' check (status in ('antri','diproses','terkirim','gagal','batal')),
  attempts int not null default 0,
  response text not null default '',
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz);
create unique index if not exists wa_queue_invoice_uq on app.wa_queue(sale_id) where kind = 'invoice';
create unique index if not exists wa_queue_payment_uq on app.wa_queue(payment_id) where payment_id is not null;
create index if not exists wa_queue_status_idx on app.wa_queue(status, created_at);
alter table app.wa_config enable row level security;
alter table app.wa_queue enable row level security;

create or replace function app.wa_default(kind text) returns text language sql immutable as $$
  select case kind when 'invoice' then
E'*{toko}*\nInvoice *{nomor}*\n{tanggal}\n\nYth. {nama},\nberikut rincian belanja Anda:\n\n{rincian}\n\nSubtotal: {subtotal}\nDiskon: {diskon}\n*Total: {total}*\nDibayar: {dibayar}\nSisa tagihan: {sisa}\nStatus: *{status}*\n\n{footer}\n\nBalas STOP bila tidak ingin menerima pesan ini.'
  else
E'*{toko}*\nPembayaran diterima\n\nYth. {nama},\npembayaran *{jumlah}* ({metode}) untuk invoice *{nomor}* sudah kami terima.\n\nTotal: {total}\nSudah dibayar: {dibayar}\nSisa tagihan: {sisa}\nStatus: *{status}*\n\n{footer}'
  end
$$;

-- 08… / 8… / 62… → 628…; selain nomor seluler Indonesia dianggap tidak valid
create or replace function app.wa_phone(v text) returns text language sql immutable as $$
  select case when n ~ '^628[0-9]{7,11}$' then n end from (
    select case when d like '0%' then '62' || substr(d, 2) when d like '8%' then '62' || d else d end n
    from (select regexp_replace(coalesce(v,''), '[^0-9]', '', 'g') d) a) b
$$;

create or replace function app.wa_message(p_sale uuid, p_payment uuid default null) returns text language plpgsql stable as $$
declare s app.sales; st app.settings; c app.wa_config; cust text; rin text; due bigint; tpl text; pay app.sale_payments;
begin
  select * into s from app.sales where id = p_sale;
  select * into st from app.settings where id = 1;
  select * into c from app.wa_config where id = 1;
  select name into cust from app.customers where id = s.customer_id;
  due := greatest(s.total - s.returned - s.paid, 0);
  select string_agg('• ' || i.name || E'\n  ' || replace(trim_scale(i.qty)::text, '.', ',')
      || case when i.unit_name ~ '[0-9]' then ' × ' else ' ' end || i.unit_name
      || ' @ ' || app.rp(i.price) || ' = ' || app.rp(i.line_total), E'\n' order by i.name)
    into rin from app.sale_items i where i.sale_id = s.id;
  if p_payment is null then tpl := coalesce(nullif(c.tpl_invoice,''), app.wa_default('invoice'));
  else
    select * into pay from app.sale_payments where id = p_payment;
    tpl := coalesce(nullif(c.tpl_payment,''), app.wa_default('pelunasan'));
    tpl := replace(replace(tpl, '{jumlah}', app.rp(pay.amount)), '{metode}', case pay.method when 'qris' then 'QRIS' else initcap(pay.method) end);
  end if;
  tpl := replace(tpl, '{nomor}', s.number);
  tpl := replace(tpl, '{tanggal}', to_char(s.created_at at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI') || ' WITA');
  tpl := replace(tpl, '{subtotal}', app.rp(s.subtotal));
  tpl := replace(tpl, '{diskon}', app.rp(s.discount));
  tpl := replace(tpl, '{total}', app.rp(s.total));
  tpl := replace(tpl, '{dibayar}', app.rp(s.paid));
  tpl := replace(tpl, '{sisa}', app.rp(due));
  tpl := replace(tpl, '{status}', case when due = 0 then 'Lunas' when s.paid > 0 then 'DP' else 'Belum Dibayar' end);
  tpl := replace(tpl, '{toko}', coalesce(st.store_name,''));
  tpl := replace(tpl, '{footer}', coalesce(st.footer,''));
  tpl := replace(tpl, '{rincian}', coalesce(rin,''));
  return replace(tpl, '{nama}', coalesce(cust, 'Pelanggan'));
end $$;

create or replace function app.wa_enqueue(p_sale uuid, p_payment uuid default null) returns boolean language plpgsql as $$
declare c app.wa_config; s app.sales; cu app.customers; ph text;
begin
  select * into c from app.wa_config where id = 1;
  if not c.active or (p_payment is null and not c.send_invoice) or (p_payment is not null and not c.send_payment) then return false; end if;
  select * into s from app.sales where id = p_sale;
  if s.id is null or s.void then return false; end if;
  select * into cu from app.customers where id = s.customer_id;
  ph := app.wa_phone(cu.phone);
  if ph is null or cu.wa_optout then return false; end if;
  insert into app.wa_queue(kind, sale_id, payment_id, phone, name, message)
  values (case when p_payment is null then 'invoice' else 'pelunasan' end, s.id, p_payment, ph, cu.name, app.wa_message(s.id, p_payment))
  on conflict do nothing;
  return true;
end $$;

-- Pemicu dijalankan saat commit (barang & pembayaran sudah lengkap). Gagal antre tidak pernah membatalkan transaksi.
create or replace function app.wa_on_sale() returns trigger language plpgsql security definer set search_path = app, public as $$
begin
  begin perform app.wa_enqueue(new.id);
  exception when others then raise warning 'wa_on_sale: %', sqlerrm; end;
  return null;
end $$;

create or replace function app.wa_on_payment() returns trigger language plpgsql security definer set search_path = app, public as $$
begin
  begin
    -- pembayaran yang dibuat bersama penjualan sudah tercantum di invoice; hanya pelunasan susulan yang dikirim
    if exists(select 1 from app.sales where id = new.sale_id and synced_at < now()) then
      perform app.wa_enqueue(new.sale_id, new.id);
    end if;
  exception when others then raise warning 'wa_on_payment: %', sqlerrm; end;
  return null;
end $$;

drop trigger if exists wa_sale on app.sales;
create constraint trigger wa_sale after insert on app.sales deferrable initially deferred for each row execute function app.wa_on_sale();
drop trigger if exists wa_payment on app.sale_payments;
create constraint trigger wa_payment after insert on app.sale_payments deferrable initially deferred for each row execute function app.wa_on_payment();

create or replace function public.wa_admin(action text, payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = app, public as $$
declare p app.profiles; d jsonb := coalesce(payload,'{}'); c app.wa_config; s app.sales; cu app.customers; q app.wa_queue; ph text;
begin
  if auth.uid() is null then raise exception 'AUTH: Belum masuk'; end if;
  p := app.me();
  select * into c from app.wa_config where id = 1;
  case action
  when 'status' then
    p := app.need('owner');
    return jsonb_build_object('active', c.active, 'send_invoice', c.send_invoice, 'send_payment', c.send_payment,
      'tpl_invoice', coalesce(nullif(c.tpl_invoice,''), app.wa_default('invoice')),
      'tpl_payment', coalesce(nullif(c.tpl_payment,''), app.wa_default('pelunasan')),
      'default_invoice', app.wa_default('invoice'), 'default_payment', app.wa_default('pelunasan'), 'last_run', c.last_run,
      'counts', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from app.wa_queue group by status) x),
      'items', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
          select w.id, w.kind, w.name, w.phone, w.status, w.attempts, w.response, w.created_at, w.sent_at, sa.number
          from app.wa_queue w join app.sales sa on sa.id = w.sale_id order by w.created_at desc limit 100) x));
  when 'save' then
    p := app.need('owner');
    if length(coalesce(d->>'tpl_invoice','')) > 4000 or length(coalesce(d->>'tpl_payment','')) > 4000 then raise exception 'Template terlalu panjang'; end if;
    update app.wa_config set active = coalesce((d->>'active')::boolean, active),
      send_invoice = coalesce((d->>'send_invoice')::boolean, send_invoice),
      send_payment = coalesce((d->>'send_payment')::boolean, send_payment),
      tpl_invoice = case when d ? 'tpl_invoice' then nullif(nullif(d->>'tpl_invoice', app.wa_default('invoice')), '') else tpl_invoice end,
      tpl_payment = case when d ? 'tpl_payment' then nullif(nullif(d->>'tpl_payment', app.wa_default('pelunasan')), '') else tpl_payment end
      where id = 1;
    perform app.log('pengaturan', 'Notifikasi WhatsApp diubah', d);
  when 'retry' then
    p := app.need('owner');
    update app.wa_queue set status = 'antri', attempts = 0, response = '' where id = (d->>'id')::uuid and status in ('gagal','batal');
    if not found then raise exception 'Pesan ini tidak bisa dikirim ulang'; end if;
    perform app.log('wa_kirim_ulang', d->>'id');
  when 'cancel' then
    p := app.need('owner');
    update app.wa_queue set status = 'batal', response = 'Dibatalkan Owner' where id = (d->>'id')::uuid and status = 'antri';
    if not found then raise exception 'Pesan ini sudah diproses'; end if;
    perform app.log('wa_batal', d->>'id');
  when 'send_invoice' then
    select * into s from app.sales where id = (d->>'sale_id')::uuid;
    if s.id is null or (p.role = 'cashier' and s.cashier_id <> p.id) then raise exception 'AKSES: Transaksi tidak ditemukan'; end if;
    if s.void then raise exception 'Transaksi sudah dibatalkan'; end if;
    if not c.active then raise exception 'Notifikasi WhatsApp belum diaktifkan Owner'; end if;
    select * into cu from app.customers where id = s.customer_id;
    ph := app.wa_phone(cu.phone);
    if ph is null then raise exception 'Nomor WhatsApp pelanggan belum valid'; end if;
    if cu.wa_optout then raise exception 'Pelanggan ini tidak ingin menerima pesan WhatsApp'; end if;
    select * into q from app.wa_queue where sale_id = s.id and kind = 'invoice' for update;
    if q.status in ('antri','diproses') then raise exception 'Invoice ini sedang dalam antrean'; end if;
    if q.id is null then
      insert into app.wa_queue(kind, sale_id, phone, name, message) values ('invoice', s.id, ph, cu.name, app.wa_message(s.id));
    else
      update app.wa_queue set phone = ph, name = cu.name, message = app.wa_message(s.id), status = 'antri', attempts = 0,
        response = '', created_at = now(), sent_at = null where id = q.id;
    end if;
    perform app.log('wa_kirim_invoice', s.number);
  when 'contact' then
    select * into cu from app.customers where id = (d->>'customer_id')::uuid;
    return jsonb_build_object('optout', coalesce(cu.wa_optout, false), 'valid', app.wa_phone(cu.phone) is not null,
      'last', (select jsonb_build_object('status', w.status, 'at', coalesce(w.sent_at, w.created_at), 'number', sa.number)
        from app.wa_queue w join app.sales sa on sa.id = w.sale_id where sa.customer_id = cu.id order by w.created_at desc limit 1));
  when 'optout' then
    p := app.need('owner','admin');
    update app.customers set wa_optout = (d->>'value')::boolean where id = (d->>'customer_id')::uuid and wa_optout is distinct from (d->>'value')::boolean;
    if found then
      if (d->>'value')::boolean then
        update app.wa_queue w set status = 'batal', response = 'Pelanggan berhenti berlangganan'
          from app.sales sa where sa.id = w.sale_id and sa.customer_id = (d->>'customer_id')::uuid and w.status = 'antri';
      end if;
      perform app.log('wa_langganan', d->>'customer_id', d);
    end if;
  else raise exception 'Aksi tidak dikenal';
  end case;
  return '{"ok":true}';
end $$;

-- Khusus Edge Function wa-send (kunci service_role)
create or replace function public.wa_check_key(p_key text) returns boolean language sql stable security definer set search_path = app, public as
$$ select exists(select 1 from app.wa_config where cron_key = p_key) $$;

create or replace function public.wa_claim(p_limit int default 10) returns jsonb language plpgsql security definer set search_path = app, public as $$
declare res jsonb;
begin
  update app.wa_config set last_run = now() where id = 1;
  -- proses terputus di tengah: bisa saja sudah terkirim, jadi tidak diulang otomatis
  update app.wa_queue set status = 'gagal', response = 'Status tidak pasti (proses terputus). Cek di WhatsApp sebelum kirim ulang.'
    where status = 'diproses' and claimed_at < now() - interval '10 minutes';
  if not (select active from app.wa_config where id = 1) then return '[]'; end if;
  update app.wa_queue w set status = 'batal', response = 'Transaksi dibatalkan atau pelanggan berhenti berlangganan'
    from app.sales s join app.customers c on c.id = s.customer_id
    where w.sale_id = s.id and w.status = 'antri' and (s.void or c.wa_optout);
  with pick as (select id from app.wa_queue where status = 'antri' order by created_at limit least(greatest(p_limit,1),10) for update skip locked),
  upd as (update app.wa_queue w set status = 'diproses', claimed_at = now(), attempts = attempts + 1 from pick where w.id = pick.id returning w.id, w.phone, w.message)
  select coalesce(jsonb_agg(upd), '[]') into res from upd;
  return res;
end $$;

create or replace function public.wa_report(p_id uuid, p_ok boolean, p_response text, p_retry boolean default false) returns void
language sql security definer set search_path = app, public as $$
  update app.wa_queue set
    status = case when p_ok then 'terkirim' when p_retry and attempts < 3 then 'antri' else 'gagal' end,
    response = left(coalesce(p_response,''), 300), sent_at = case when p_ok then now() end
  where id = p_id and status = 'diproses'
$$;

revoke all on function public.wa_admin(text,jsonb) from public;
revoke all on function public.wa_check_key(text) from public;
revoke all on function public.wa_claim(int) from public;
revoke all on function public.wa_report(uuid,boolean,text,boolean) from public;
do $$ begin
  if exists(select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.wa_admin(text,jsonb) from anon;
    revoke all on function public.wa_check_key(text) from anon, authenticated;
    revoke all on function public.wa_claim(int) from anon, authenticated;
    revoke all on function public.wa_report(uuid,boolean,text,boolean) from anon, authenticated;
    grant execute on function public.wa_admin(text,jsonb) to authenticated;
    grant execute on function public.wa_check_key(text) to service_role;
    grant execute on function public.wa_claim(int) to service_role;
    grant execute on function public.wa_report(uuid,boolean,text,boolean) to service_role;
  end if;
end $$;
