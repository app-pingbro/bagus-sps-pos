create or replace function public.register_profile(new_id uuid, new_name text, new_email text, new_role text)
returns void language plpgsql security definer set search_path=app,public as $$
begin
  perform app.need('owner');
  if new_role not in ('admin','cashier') then raise exception 'Peran tidak valid'; end if;
  insert into app.profiles(id,full_name,email,role) values(new_id,new_name,new_email,new_role);
  perform app.log('pengguna_baru', new_name);
end $$;
revoke all on function public.register_profile(uuid,text,text,text) from public;
do $$ begin
  if exists(select 1 from pg_roles where rolname='anon') then
    revoke all on function public.register_profile(uuid,text,text,text) from anon;
    grant execute on function public.register_profile(uuid,text,text,text) to authenticated;
  end if;
end $$;
