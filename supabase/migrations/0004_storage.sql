-- Bucket: foto produk (publik) dan bukti (privat, dibuka lewat tautan sementara)
insert into storage.buckets(id,name,public,file_size_limit) values ('products','products',true,2097152),('proofs','proofs',false,5242880) on conflict do nothing;
create or replace function public.my_role() returns text language sql stable security definer set search_path=app as
$$ select role from app.profiles where id=auth.uid() and active $$;
revoke all on function public.my_role() from public, anon;
grant execute on function public.my_role() to authenticated;
create policy "produk tulis" on storage.objects for insert to authenticated with check (bucket_id='products' and public.my_role() in ('owner','admin'));
create policy "bukti tulis" on storage.objects for insert to authenticated with check (bucket_id='proofs' and public.my_role() is not null and (storage.foldername(name))[1] = auth.uid()::text);
create policy "bukti baca" on storage.objects for select to authenticated using (bucket_id='proofs' and (public.my_role() in ('owner','admin') or (storage.foldername(name))[1] = auth.uid()::text));
