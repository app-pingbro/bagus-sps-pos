-- BAGUS SPS — skema inti. Semua tabel berada di skema "app" yang TIDAK diekspos API.
-- Klien hanya bisa memanggil public.api_read() dan public.api_write().
create schema if not exists app;

create table app.profiles(
  id uuid primary key references auth.users(id),
  full_name text not null, email text not null,
  role text not null check (role in ('owner','admin','cashier')),
  active boolean not null default true,
  can_view_profit boolean not null default false,
  dark boolean not null default false,
  created_at timestamptz not null default now());

create table app.settings(
  id int primary key default 1 check (id=1),
  store_name text not null default 'BAGUS SPS',
  tagline text not null default 'Perlengkapan Sablon',
  address text not null default '[Alamat toko]',
  phone text not null default '',
  footer text not null default 'Terima Kasih',
  discount_limit_pct numeric not null default 0,
  cashier_expense_limit bigint not null default 0,
  min_dp_pct numeric not null default 30,
  paper_mm int not null default 80);
insert into app.settings(id) values(1);

create table app.devices(code text primary key, device_id uuid unique not null, user_id uuid, last_seen timestamptz default now());
create table app.categories(id uuid primary key default gen_random_uuid(), name text unique not null);

create table app.products(
  id uuid primary key default gen_random_uuid(),
  sku text unique not null, barcode text, name text not null,
  category_id uuid references app.categories, description text default '',
  base_unit text not null, min_stock numeric(14,3) not null default 0,
  image_path text, active boolean not null default true,
  updated_at timestamptz not null default now());
create table app.product_units(
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references app.products,
  name text not null, factor numeric(14,3) not null check (factor>0),
  price_retail bigint not null check (price_retail>=0),
  price_wholesale bigint not null check (price_wholesale>=0),
  active boolean not null default true, sort int not null default 0);
create table app.price_history(unit_id uuid not null, price_retail bigint, price_wholesale bigint, replaced_at timestamptz not null default now());
create table app.product_costs(product_id uuid primary key references app.products, avg_cost numeric(18,4) not null default 0);
create table app.product_stock(product_id uuid primary key references app.products, qty numeric(14,3) not null default 0);

create table app.stock_movements(
  id bigint generated always as identity primary key,
  product_id uuid not null references app.products, qty numeric(14,3) not null,
  type text not null, ref_id uuid, note text default '', user_id uuid,
  created_at timestamptz not null default now());
create index on app.stock_movements(product_id, created_at desc);

create or replace function app.apply_stock() returns trigger language plpgsql as $$
begin
  insert into app.product_stock(product_id, qty) values(new.product_id, new.qty)
  on conflict (product_id) do update set qty = app.product_stock.qty + excluded.qty;
  return new;
end $$;
create trigger t_stock after insert on app.stock_movements for each row execute function app.apply_stock();

create table app.customers(id uuid primary key default gen_random_uuid(), name text not null, phone text default '', address text default '', email text default '', price_type text not null default 'eceran' check (price_type in ('eceran','grosir')), created_at timestamptz default now());
create table app.suppliers(id uuid primary key default gen_random_uuid(), name text not null, phone text default '', address text default '', email text default '', created_at timestamptz default now());

create table app.accounts(id uuid primary key default gen_random_uuid(), name text not null, type text not null check (type in ('cash','bank','qris')), active boolean not null default true, sort int default 0);
insert into app.accounts(name,type,sort) values ('Kas Tunai','cash',1),('Bank','bank',2),('QRIS','qris',3);
create table app.expense_categories(id uuid primary key default gen_random_uuid(), name text unique not null);
insert into app.expense_categories(name) values ('Operasional'),('Gaji'),('Sewa'),('Listrik & Air'),('Transportasi'),('Biaya Bank/QRIS'),('Lainnya');
insert into app.categories(name) values ('Tinta'),('Screen'),('Frame Aluminium'),('Rakel'),('Obat Afdruk'),('Emulsi'),('Sensitizer'),('Polyfilm'),('Perlengkapan Lain');

-- amount bertanda: positif = uang masuk ke akun
create table app.cash_entries(
  id uuid primary key default gen_random_uuid(), account_id uuid not null references app.accounts,
  amount bigint not null, type text not null
    check (type in ('opening','sale','receivable','income','expense','transfer','purchase','debt','refund','reversal','adjustment')),
  category_id uuid references app.expense_categories, ref_id uuid, note text default '', proof_path text,
  user_id uuid, created_at timestamptz not null default now());
create index on app.cash_entries(account_id, created_at);
create index on app.cash_entries(created_at);

create table app.sales(
  id uuid primary key, number text unique not null, device_code text,
  cashier_id uuid not null references app.profiles, customer_id uuid references app.customers,
  price_type text not null, subtotal bigint not null, discount bigint not null default 0,
  total bigint not null, paid bigint not null default 0, returned bigint not null default 0,
  change bigint not null default 0, tendered bigint not null default 0,
  dp_pct numeric not null default 100, method text not null default 'tunai',
  void boolean not null default false, has_return boolean not null default false,
  note text default '', approval_id uuid, created_at timestamptz not null, synced_at timestamptz not null default now());
create index on app.sales(created_at desc);
create index on app.sales(customer_id);
create table app.sale_items(
  id uuid primary key default gen_random_uuid(), sale_id uuid not null references app.sales,
  product_id uuid not null references app.products, name text not null, unit_name text not null,
  factor numeric(14,3) not null, qty numeric(14,3) not null check (qty>0), price bigint not null,
  line_total bigint not null, returned_qty numeric(14,3) not null default 0);
create index on app.sale_items(sale_id);
create table app.sale_item_costs(item_id uuid primary key references app.sale_items, cost_base numeric(18,4) not null, restocked_qty numeric(14,3) not null default 0);
create table app.sale_payments(id uuid primary key default gen_random_uuid(), sale_id uuid not null references app.sales, method text not null, account_id uuid not null, amount bigint not null, proof_path text, created_at timestamptz not null default now());
create table app.sale_returns(id uuid primary key default gen_random_uuid(), sale_id uuid not null references app.sales, value bigint not null, refunded bigint not null, detail jsonb not null, reason text, user_id uuid, created_at timestamptz default now());

create table app.purchases(
  id uuid primary key default gen_random_uuid(), number text not null, supplier_id uuid not null references app.suppliers,
  date date not null, total bigint not null, paid bigint not null default 0, note text default '',
  proof_path text, user_id uuid, created_at timestamptz not null default now());
create table app.purchase_items(id uuid primary key default gen_random_uuid(), purchase_id uuid not null references app.purchases, product_id uuid not null, name text, unit_name text, factor numeric(14,3), qty numeric(14,3) not null check (qty>0), price bigint not null check (price>=0));
create table app.purchase_payments(id uuid primary key default gen_random_uuid(), purchase_id uuid not null references app.purchases, account_id uuid not null, amount bigint not null, created_at timestamptz default now());
create table app.stock_opnames(id uuid primary key default gen_random_uuid(), lines jsonb not null, note text, user_id uuid, created_at timestamptz default now());

create table app.approvals(
  id uuid primary key default gen_random_uuid(), action text not null, payload jsonb not null,
  fingerprint text, summary text not null, reason text default '',
  status text not null default 'pending' check (status in ('pending','approved','rejected','used')),
  requested_by uuid not null, decided_by uuid, decided_at timestamptz, note text,
  created_at timestamptz not null default now());
create table app.sync_reviews(id uuid primary key, user_id uuid not null, payload jsonb not null, reason text, status text not null default 'open', created_at timestamptz default now());
create table app.cash_audits(
  id uuid primary key default gen_random_uuid(), period_from date not null, cutoff timestamptz not null,
  lines jsonb not null, difference bigint not null, status text not null, note text default '',
  proof_path text, user_id uuid, created_at timestamptz default now());
create table app.audit_logs(id bigint generated always as identity primary key, user_id uuid, action text not null, detail text default '', data jsonb, created_at timestamptz not null default now());
create table app.requests(id uuid primary key, user_id uuid, result jsonb, created_at timestamptz default now());

-- Log audit hanya bisa ditambah
create or replace function app.deny() returns trigger language plpgsql as $$ begin raise exception 'Log audit tidak dapat diubah'; end $$;
create trigger t_audit_ro before update or delete on app.audit_logs for each row execute function app.deny();

do $$ declare r record; begin
  for r in select tablename from pg_tables where schemaname='app' loop
    execute format('alter table app.%I enable row level security', r.tablename);
  end loop;
end $$;
