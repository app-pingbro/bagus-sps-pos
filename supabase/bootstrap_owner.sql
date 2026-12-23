-- Jalankan SEKALI di SQL Editor setelah membuat user pertama di Authentication > Users.
insert into app.profiles(id, full_name, email, role)
select id, 'Owner', email, 'owner' from auth.users where email = 'GANTI-DENGAN-EMAIL-OWNER';
