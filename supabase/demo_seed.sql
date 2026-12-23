insert into auth.users values
 ('00000000-0000-0000-0000-000000000001','owner@demo.id'),
 ('00000000-0000-0000-0000-000000000002','admin@demo.id'),
 ('00000000-0000-0000-0000-000000000003','kasir@demo.id');
insert into app.profiles(id,full_name,email,role) values
 ('00000000-0000-0000-0000-000000000001','Dek Agus','owner@demo.id','owner'),
 ('00000000-0000-0000-0000-000000000002','Admin Rina','admin@demo.id','admin'),
 ('00000000-0000-0000-0000-000000000003','Kasir Demo','kasir@demo.id','cashier');
update app.accounts set name='Bank BCA' where type='bank';
select set_config('app.uid','00000000-0000-0000-0000-000000000001',false);
select public.api_write('cash', jsonb_build_object('kind','opening','account_id',(select id from app.accounts where type='cash'),'amount',2000000,'note','Saldo awal'), gen_random_uuid());
select public.api_write('cash', jsonb_build_object('kind','opening','account_id',(select id from app.accounts where type='bank'),'amount',15000000,'note','Saldo awal'), gen_random_uuid());
select public.api_write('product', jsonb_build_object('sku',v.sku,'name',v.name,'base_unit',v.base,'min_stock',v.min,'cost',v.cost,'opening_stock',v.stock,
  'category_id',(select id from app.categories where name=v.cat),
  'units',jsonb_build_array(jsonb_build_object('name',v.unit,'factor',v.factor,'price_retail',v.retail,'price_wholesale',v.whole))), gen_random_uuid())
from (values
 ('WB-WMX-1K','White MX 2000 1Kg','Tinta','gram',3000,72,20000,'1 kg',1000,105000,98000),
 ('PLS-MGT-1K','Plastisol Magenta 1Kg','Tinta','gram',3000,80,8000,'1 kg',1000,112000,104000),
 ('SCR-ALU-61','Screen Aluminium T61','Screen','pcs',3,85000,0,'pcs',1,121000,112000),
 ('AFD-ULN-1L','Obat Afdruk Ulano TZ 1L','Obat Afdruk','ml',2000,104,6000,'botol 1 L',1000,145000,135000),
 ('RKL-MRH-30','Rakel Karet Merah 30cm','Rakel','pcs',5,55000,2,'pcs',1,85000,78000),
 ('WB-BLK-1K','CMYK Black Ant 1Kg','Tinta','gram',3000,71,14000,'1 kg',1000,105000,98000)
) v(sku,name,cat,base,min,cost,stock,unit,factor,retail,whole);
select public.api_write('partner', '{"type":"customer","name":"Sablon Maju Jaya","phone":"081234567890","price_type":"grosir"}', gen_random_uuid());
select public.api_write('partner', '{"type":"supplier","name":"CV Sumber Tinta","phone":"081298765432"}', gen_random_uuid());
