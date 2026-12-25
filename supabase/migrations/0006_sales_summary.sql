-- Ringkasan Rekap Penjualan per periode. Dipanggil lewat api_read('sales_summary').
--  total, methods, statuses : jumlah nota per periode untuk filter metode & status
--  omzet      : penjualan setelah diskon dan retur, tanpa nota batal
--  piutang    : sisa tagihan (saat ini) dari nota pada periode
--  laci       : saldo akun kas tunai pada akhir periode (Owner/Admin)
--  net_profit : omzet - HPP - pengeluaran tercatat (Owner / Admin yang diizinkan)
-- Kasir hanya melihat omzet & piutang dari transaksinya sendiri.
create or replace function app.r_sales_summary(p app.profiles, d1 date, d2 date)
returns jsonb language plpgsql stable as $$
declare mgr boolean := p.role in ('owner','admin'); prof boolean := p.role='owner' or (p.role='admin' and p.can_view_profit);
  res jsonb; omzet bigint; gross bigint; ex bigint;
begin
  select jsonb_build_object(
      'omzet', coalesce(sum(total-returned),0), 'count', count(*),
      'piutang', coalesce(sum(greatest(total-returned-paid,0)),0),
      'piutang_count', count(*) filter (where total-returned>paid))
    into res from app.sales
   where not void and app.day(created_at) between d1 and d2 and (mgr or cashier_id=p.id);
  res := res || (select jsonb_build_object(
      'total', count(*),
      'statuses', jsonb_build_object(
        'lunas', count(*) filter (where app.status_of(s)='Lunas'),
        'piutang', count(*) filter (where not s.void and s.total-s.returned>s.paid),
        'batal', count(*) filter (where s.void or s.has_return)),
      'methods', (select coalesce(jsonb_object_agg(method, n),'{}') from (select method, count(*) n from app.sales
          where app.day(created_at) between d1 and d2 and (mgr or cashier_id=p.id) group by method) m))
    from app.sales s where app.day(s.created_at) between d1 and d2 and (mgr or s.cashier_id=p.id));
  if mgr then
    res := res || jsonb_build_object('laci', (select coalesce(sum(e.amount),0) from app.cash_entries e
      join app.accounts a on a.id=e.account_id where a.type='cash' and app.day(e.created_at) <= d2));
  end if;
  if prof then
    omzet := (res->>'omzet')::bigint;
    gross := app.gross(d1,d2);
    select coalesce(-sum(amount),0) into ex from app.cash_entries where type='expense' and app.day(created_at) between d1 and d2;
    res := res || jsonb_build_object('hpp', omzet-gross, 'expense', ex, 'net_profit', gross-ex);
  end if;
  return res;
end $$;
revoke all on function app.r_sales_summary(app.profiles, date, date) from public;
