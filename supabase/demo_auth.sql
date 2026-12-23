-- Hanya untuk mode demo & pengujian lokal (di Supabase, skema auth sudah ada).
create schema if not exists auth;
create table auth.users(id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true),'')::uuid $$;
