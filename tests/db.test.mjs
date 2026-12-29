import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';

const db = new PGlite();
const sql = (f) => readFileSync(new URL('../supabase/' + f, import.meta.url), 'utf8');
for (const f of ['demo_auth.sql', 'migrations/0001_schema.sql', 'migrations/0002_write.sql', 'migrations/0003_read.sql', 'migrations/0005_users.sql', 'migrations/0006_sales_summary.sql', 'migrations/0007_stock.sql', 'migrations/0008_variants.sql', 'migrations/0009_unlimited.sql', 'migrations/0010_receipt_partners.sql', 'migrations/0011_indexes.sql', 'migrations/0012_categories.sql', 'migrations/0013_credit_approval.sql', 'migrations/0014_wa_invoice.sql', 'migrations/0015_unlimited_single.sql', 'migrations/0016_saldo_awal_import_pelanggan.sql', 'migrations/0017_modal_varian.sql', 'migrations/0018_urutan_varian.sql', 'migrations/0019_rekap_bersama.sql', 'migrations/0020_stok_ubah_produk.sql', 'demo_seed.sql']) await db.exec(sql(f));

const U = { owner: '00000000-0000-0000-0000-000000000001', admin: '00000000-0000-0000-0000-000000000002', cashier: '00000000-0000-0000-0000-000000000003' };
const as = (r) => db.query("select set_config('app.uid',$1,false)", [U[r] ?? r]);
const read = async (a, p = {}) => (await db.query('select public.api_read($1,$2::jsonb) r', [a, JSON.stringify(p)])).rows[0].r;
const write = async (a, p, id = uuid()) => (await db.query('select public.api_write($1,$2::jsonb,$3) r', [a, JSON.stringify(p), id])).rows[0].r;
let pass = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('  ok', name); } catch (e) { console.log('GAGAL', name, '\n ', e.message); process.exitCode = 1; } };

await as('owner');
let pos = await read('pos');
const prod = (sku) => pos.products.find((p) => p.sku === sku);
const cash = pos.accounts.find((a) => a.type === 'cash').id;
const bank = pos.accounts.find((a) => a.type === 'bank').id;
const cust = pos.customers[0].id;
const bal = async (id) => { await as('owner'); return (await read('finance')).accounts.find((a) => a.id === id).balance; };
const stock = async (sku) => { pos = await read('pos'); return Number(prod(sku).stock); };
const sale = (sku, qty, price, paid, extra = {}) => ({ id: uuid(), number: 'BSPS-K1-' + Math.random().toString().slice(2, 8), device_code: 'K1', created_at: new Date().toISOString(),
  items: [{ unit_id: prod(sku).units[0].id, qty, price }], discount: 0, payments: paid ? [{ method: 'tunai', account_id: cash, amount: paid }] : [], ...extra });

await as('cashier');
await t('Kasir tidak menerima harga modal', async () => {
  const s = JSON.stringify(await read('pos'));
  assert.ok(!/cost|avg_cost/.test(s));
  await assert.rejects(read('stock'), /AKSES/);
  await assert.rejects(read('finance'), /AKSES/);
  await assert.rejects(read('report', { kind: 'penjualan' }), /AKSES/);
});

let first;
await t('penjualan tunai: stok, kas, konversi satuan', async () => {
  const k0 = await bal(cash); await as('cashier');
  first = sale('WB-WMX-1K', 2, 105000, 210000);
  await write('sale', first);
  await as('cashier'); assert.equal(await stock('WB-WMX-1K'), 18000);
  assert.equal(await bal(cash), k0 + 210000);
});

await t('kirim ulang tidak menggandakan (req_id sama & id sama)', async () => {
  await as('cashier'); const req = uuid(), s = sale('WB-BLK-1K', 1, 105000, 105000);
  await write('sale', s, req); await write('sale', s, req); await write('sale', s);
  assert.equal(await stock('WB-BLK-1K'), 13000);
});

await t('saklar persetujuan: aktif menahan semua DP, nonaktif meloloskan; hanya Owner', async () => {
  await as('cashier');
  await assert.rejects(write('sale', sale('PLS-MGT-1K', 1, 112000, 56000, { customer_id: cust })), /BUTUH_PERSETUJUAN/);
  await assert.rejects(write('credit_approval', { active: false }), /AKSES|berhak/);
  await as('admin'); await assert.rejects(write('credit_approval', { active: false }), /AKSES|berhak/);
  await as('owner'); await write('credit_approval', { active: false }); await write('credit_approval', { active: false });
  assert.equal((await read('pos')).settings.credit_approval, false);
  assert.equal((await db.query("select count(*)::int n from app.audit_logs where detail like 'Persetujuan Owner%'")).rows[0].n, 1);
});

await t('nonaktif: DP di bawah minimum & tanpa DP langsung tersimpan', async () => {
  await as('cashier');
  await write('sale', sale('PLS-MGT-1K', 1, 112000, 33600, { customer_id: cust }));
  await write('sale', sale('PLS-MGT-1K', 1, 112000, 1000, { customer_id: cust }));
  const s = sale('PLS-MGT-1K', 1, 112000, 0, { customer_id: cust }); await write('sale', s);
  const d = await read('sale', { id: s.id }); assert.equal(d.approved_by, null); assert.equal(d.owner_handled, false);
  await assert.rejects(write('sale', sale('WB-BLK-1K', 1, 1000, 1000)), /Harga manual/);
});

await t('DP tanpa pelanggan ditolak', async () => {
  await as('cashier'); await assert.rejects(write('sale', sale('PLS-MGT-1K', 1, 112000, 50000)), /pelanggan/);
});

await t('harga manual & diskon butuh persetujuan', async () => {
  await as('cashier');
  await assert.rejects(write('sale', sale('WB-BLK-1K', 1, 1000, 1000)), /Harga manual/);
  await assert.rejects(write('sale', sale('WB-BLK-1K', 1, 105000, 100000, { discount: 5000 })), /Diskon/);
});

await t('persetujuan berlaku sekali, hanya untuk isi yang sama', async () => {
  await as('owner'); await write('credit_approval', { active: true });
  await as('cashier');
  await assert.rejects(write('sale', sale('PLS-MGT-1K', 1, 112000, 0, { customer_id: cust })), /BUTUH_PERSETUJUAN/);
  const s = sale('PLS-MGT-1K', 1, 112000, 10000, { customer_id: cust });
  const { approval_id } = await write('sale_approval', { sale: s });
  await assert.rejects(write('sale', { ...s, approval_id }), /BUTUH/);
  await as('admin'); await assert.rejects(write('decide', { id: approval_id, approve: true }), /AKSES/);
  await as('owner'); await write('decide', { id: approval_id, approve: true });
  await as('cashier');
  await assert.rejects(write('sale', { ...s, approval_id, items: [{ ...s.items[0], qty: 2 }] }), /BUTUH/);
  await write('sale', { ...s, approval_id });
  assert.ok((await read('sale', { id: s.id })).approved_by);
  await assert.rejects(write('sale', { ...s, id: uuid(), number: 'X', approval_id }), /BUTUH/);
  await as('owner'); await write('credit_approval', { active: false });
});

await t('stok boleh minus dengan peringatan', async () => {
  await as('cashier');
  const r = await write('sale', sale('SCR-ALU-61', 1, 121000, 121000));
  assert.match(r.warnings[0], /-1/);
  assert.equal(await stock('SCR-ALU-61'), -1);
});

await t('pembatalan oleh Kasir diajukan, setelah disetujui membalik stok & kas', async () => {
  const k0 = await bal(cash); const s0 = await stock('WB-WMX-1K');
  await as('cashier'); const r = await write('void', { sale_id: first.id, reason: 'salah' });
  assert.ok(r.pending); assert.equal(await bal(cash), k0);
  await as('owner'); await write('decide', { id: r.approval_id, approve: true });
  assert.equal(await bal(cash), k0 - 210000);
  assert.equal(await stock('WB-WMX-1K'), s0 + 2000);
  assert.equal((await read('sale', { id: first.id })).status, 'Dibatalkan');
});

await t('retur sebagian: barang rusak tidak kembali ke stok', async () => {
  await as('owner');
  const s = sale('WB-BLK-1K', 3, 105000, 315000); await write('sale', s);
  const item = (await read('sale', { id: s.id })).items[0].id;
  const s0 = await stock('WB-BLK-1K'), k0 = await bal(cash);
  const r = await write('return', { sale_id: s.id, mode: 'uang', account_id: cash, lines: [{ item_id: item, qty: 1, restock: false }] });
  assert.equal(r.refunded, 105000); assert.equal(await bal(cash), k0 - 105000); assert.equal(await stock('WB-BLK-1K'), s0);
  await assert.rejects(write('return', { sale_id: s.id, mode: 'uang', account_id: cash, lines: [{ item_id: item, qty: 5 }] }), /tidak valid/);
});

await t('pelunasan piutang memperbarui status dan saldo', async () => {
  await as('owner');
  const s = sale('PLS-MGT-1K', 1, 112000, 50000, { customer_id: cust }); await write('sale', s);
  await assert.rejects(write('settle', { kind: 'piutang', ref_id: s.id, account_id: bank, amount: 70000, method: 'transfer' }), /melebihi/);
  await write('settle', { kind: 'piutang', ref_id: s.id, account_id: bank, amount: 62000, method: 'transfer' });
  assert.equal((await read('sale', { id: s.id })).status, 'Lunas');
});

await t('moving average & pembelian hutang', async () => {
  await as('owner');
  const p = prod('RKL-MRH-30'); const sup = (await read('stock')).suppliers[0].id;
  const s0 = await stock('RKL-MRH-30');
  await write('purchase', { supplier_id: sup, lines: [{ unit_id: p.units[0].id, qty: 2, price: 65000 }], paid: 30000, account_id: cash });
  const st = await read('stock');
  assert.equal(Number(st.costs[p.id]), 60000); // (2×55000 + 2×65000) / 4
  assert.equal(st.purchases[0].due, 100000);
  assert.equal(await stock('RKL-MRH-30'), s0 + 2);
});

await t('transfer antar akun bukan pendapatan/biaya', async () => {
  await as('owner');
  const before = (await read('report', { kind: 'keuangan' })).summary;
  await write('cash', { kind: 'transfer', account_id: cash, to_account_id: bank, amount: 500000, note: 'setor' });
  const after = (await read('report', { kind: 'keuangan' })).summary;
  assert.equal(after['Laba Bersih'], before['Laba Bersih']);
  assert.equal(after['Pemasukan Lain'], before['Pemasukan Lain']);
});

await t('pengeluaran Kasir di atas batas menunggu persetujuan; offline review tersimpan', async () => {
  await as('cashier');
  const r = await write('cash', { kind: 'expense', account_id: cash, amount: 20000, note: 'bensin' });
  assert.ok(r.pending);
  await write('review', { sale: sale('WB-BLK-1K', 1, 500, 500), reason: 'ditolak' });
  await as('owner'); const a = await read('approvals');
  assert.equal(a.reviews.length, 1);
  await write('resolve_review', { id: a.reviews[0].id, accept: true });
});

await t('audit kas menghitung selisih', async () => {
  await as('admin');
  const sys = (await read('finance')).accounts.find((a) => a.id === cash).balance;
  await write('audit', { from: '2020-01-01', lines: [{ account_id: cash, actual: sys - 75000 }] });
  const a = (await read('finance')).audits[0];
  assert.equal(Number(a.difference), -75000); assert.equal(a.status, 'Perlu Pemeriksaan');
});

await t('Admin tanpa keuntungan; akun nonaktif diblokir', async () => {
  await as('admin'); assert.equal((await read('dashboard')).gross, undefined);
  await assert.rejects(read('report', { kind: 'keuangan' }), /AKSES/);
  await as('owner'); assert.ok('gross' in (await read('dashboard'))); await read('logs'); await read('users'); await read('partners'); await read('sales');
  await write('user', { id: U.cashier, role: 'cashier', active: false, full_name: 'Kasir Demo' });
  await as('cashier'); await assert.rejects(read('pos'), /NONAKTIF/);
  await write('review', { sale: sale('WB-BLK-1K', 1, 105000, 105000), reason: 'akun nonaktif' });
});

await t('nominal negatif ditolak; Kasir tidak bisa mengubah pelanggan', async () => {
  await as('owner');
  const s = sale('WB-BLK-1K', 1, 105000, 0, { customer_id: cust, payments: [{ method: 'tunai', account_id: cash, amount: 200000 }, { method: 'tunai', account_id: cash, amount: -95000 }] });
  await assert.rejects(write('sale', s), /tidak valid/);
  await write('user', { id: U.cashier, role: 'cashier', active: true, full_name: 'Kasir Demo' });
  await as('cashier'); await assert.rejects(write('partner', { id: cust, name: 'Sablon Maju Jaya', phone: '000' }), /AKSES/);
});
await t('fungsi internal tidak bisa dipanggil peran pengguna', async () => {
  await db.exec('create role authenticated; grant execute on function public.api_read(text,jsonb) to authenticated; set role authenticated');
  await assert.rejects(db.query('select * from app.product_costs'), /permission denied/);
  await assert.rejects(db.query("select app.w_cash('{}')"), /permission denied/);
  await db.exec('reset role');
});
await t('log audit tidak bisa diubah', async () => { await assert.rejects(db.exec('delete from app.audit_logs'), /tidak dapat/); });
await t('DP + pelunasan tidak dihitung ganda di kas, piutang, dan laporan', async () => {
  const k0 = await bal(cash), b0 = await bal(bank);
  await as('owner');
  const today = (await db.query('select app.day(now())::text d')).rows[0].d;
  const rep = async () => { await as('owner'); return (await read('report', { kind: 'penjualan', from: today, to: today })); };
  const before = await rep();
  await as('cashier');
  const s = sale('PLS-MGT-1K', 1, 112000, 40000, { customer_id: cust });
  s.payments[0] = { method: 'transfer', account_id: bank, amount: 40000 };
  await write('sale', s);
  await as('owner'); await write('settle', { kind: 'piutang', ref_id: s.id, amount: 72000, account_id: cash, method: 'tunai' });
  await assert.rejects(write('settle', { kind: 'piutang', ref_id: s.id, amount: 1, account_id: cash, method: 'tunai' }), /melebihi/);
  const d = await read('sale', { id: s.id });
  assert.deepEqual(d.payments.map((p) => [p.method, p.amount]), [['transfer', 40000], ['tunai', 72000]]);
  assert.equal(d.due, 0);
  assert.equal(await bal(bank), b0 + 40000);
  assert.equal(await bal(cash), k0 + 72000);
  const after = await rep();
  const sum = (r, k) => Number((r.summary ?? r.totals)[k]);
  assert.equal(sum(after, 'Omzet') - sum(before, 'Omzet'), 112000);
  assert.equal(sum(after, 'Dibayar') - sum(before, 'Dibayar'), 112000);
  assert.equal(sum(after, 'Piutang') - sum(before, 'Piutang'), 0);
});

await t('ringkasan rekap: laba, uang laci, piutang, dan hak akses', async () => {
  await as('owner');
  const today = (await db.query('select app.day(now())::text d')).rows[0].d;
  const get = () => read('sales_summary', { from: today, to: today });
  const a = await get(), bank0 = await bal(bank);
  const cat = (await read('pos')).expense_categories[0].id;
  await as('cashier');
  const s = sale('PLS-MGT-1K', 1, 112000, 40000, { customer_id: cust });
  await write('sale', s);
  await as('owner');
  await write('cash', { kind: 'expense', account_id: cash, amount: 5000, category_id: cat, note: 'uji' });
  await write('cash', { kind: 'expense', account_id: bank, amount: 3000, category_id: cat, note: 'uji bank' });
  const b = await get();
  assert.equal(b.omzet - a.omzet, 112000);
  assert.equal(b.piutang - a.piutang, 72000);
  assert.equal(b.laci - a.laci, 35000);
  assert.equal(b.expense - a.expense, 8000);
  assert.equal(b.net_profit - a.net_profit, 112000 - (b.hpp - a.hpp) - 8000);
  assert.ok(b.hpp > a.hpp);
  await write('settle', { kind: 'piutang', ref_id: s.id, amount: 72000, account_id: bank, method: 'transfer' });
  const c = await get();
  assert.equal(c.omzet, b.omzet); assert.equal(c.piutang, a.piutang); assert.equal(c.laci, b.laci); assert.equal(c.net_profit, b.net_profit);
  assert.equal(await bal(bank), bank0 - 3000 + 72000);
  await as('owner'); assert.equal((await read('sales_summary', { from: '2001-01-01', to: '2001-01-31' })).laci, 0);
  await as('admin'); const adm = await get(); assert.ok(!('net_profit' in adm) && !('hpp' in adm) && 'laci' in adm);
  await as('cashier'); const k = await get(); assert.ok(!('net_profit' in k) && !('hpp' in k) && !('laci' in k));
});

await t('hitungan filter metode & status sama dengan isi daftar', async () => {
  for (const role of ['owner', 'cashier']) {
    await as(role);
    const p = { from: '2000-01-01', to: '2100-01-01' };
    const list = await read('sales', p), c = await read('sales_summary', p);
    assert.equal(c.total, list.length);
    for (const m of ['tunai', 'transfer', 'qris', 'gabungan', 'kredit']) assert.equal(c.methods[m] ?? 0, list.filter((s) => s.method === m).length);
    assert.equal(c.statuses.lunas, list.filter((s) => s.status === 'Lunas').length);
    assert.equal(c.statuses.piutang, list.filter((s) => s.due > 0).length);
    assert.equal(c.statuses.batal, list.filter((s) => ['Dibatalkan', 'Diretur'].includes(s.status)).length);
    assert.ok(c.statuses.batal > 0 || role === 'cashier');
  }
  const empty = await read('sales_summary', { from: '2001-01-01', to: '2001-01-31' });
  assert.equal(empty.total, 0); assert.deepEqual(empty.methods, {});
});

await t('daftar rekap memuat nama & jumlah barang tanpa harga modal', async () => {
  await as('cashier');
  const list = await read('sales', { from: '2000-01-01', to: '2100-01-01' });
  assert.ok(list.length && list.every((s) => s.items.length && s.items[0].name && s.items[0].qty > 0));
  assert.ok(!/cost|hpp/i.test(JSON.stringify(list)));
});

const imp = async (rows, o = {}) => { await as('owner'); return write('product_import', { rows, mode: 'skip', sync_stock: false, ...o }); };
const exp = async (sku) => { await as('owner'); return (await read('stock_export')).find((r) => r.sku === sku); };
const row = (o) => ({ row: 2, sku: 'IMP-1', barcode: '899001', name: 'Lem Meja', category: 'Lem Baru', unit: 'botol', cost: 10000, retail: 15000, wholesale: 14000, stock: 12, min: 3, ...o });

await t('ringkasan stok: unit pcs, menipis/habis terpisah, nilai = modal x stok', async () => {
  await as('owner'); const s = await read('stock_summary'), list = (await read('stock_export'));
  const near = (a, b) => assert.ok(Math.abs(a - b) <= 2, `${a} != ${b}`);
  near(s.units, list.reduce((n, r) => n + Math.max(r.stock, 0), 0));
  near(s.value / 1000, list.reduce((n, r) => n + Math.max(r.stock, 0) * r.cost, 0) / 1000);
  assert.equal(s.out, list.filter((r) => r.stock <= 0).length);
  assert.equal(s.low, list.filter((r) => r.stock > 0 && r.stock <= r.min).length);
  await as('cashier'); await assert.rejects(read('stock_summary'), /AKSES/); await assert.rejects(read('stock_export'), /AKSES/);
  await assert.rejects(write('product_import', { rows: [row()] }), /AKSES/);
});

await t('import produk baru, duplikat SKU/barcode ditolak per baris', async () => {
  const before = (await (as('owner'), read('stock_summary')));
  const r = await imp([row(), row({ row: 3, sku: 'imp-1' }), row({ row: 4, sku: 'IMP-2' }), row({ row: 5, sku: 'IMP-3', barcode: '899003', retail: null })]);
  assert.deepEqual([r.created, r.skipped, r.failed.map((f) => f.row)], [1, 1, [4, 5]]);
  assert.match(r.failed[0].message, /Barcode/);
  await as('owner'); const after = await read('stock_summary');
  assert.equal(after.units, before.units + 12); assert.equal(after.value, before.value + 120000);
});

await t('import ulang tidak menggandakan stok; stok hanya disetel bila diminta', async () => {
  await imp([row({ stock: 99 })]); assert.equal((await exp('IMP-1')).stock, 12);
  await imp([row({ stock: 99, retail: 16000 })], { mode: 'update' });
  let p = await exp('IMP-1'); assert.deepEqual([p.stock, p.retail, p.cost], [12, 16000, 10000]);
  await imp([row({ stock: 20 })], { mode: 'update', sync_stock: true });
  await imp([row({ stock: 20 })], { mode: 'update', sync_stock: true });
  assert.equal((await exp('IMP-1')).stock, 20);
});

await t('ekspor lalu import kembali tidak mengubah apa pun (produk gram)', async () => {
  const a = await exp('WB-WMX-1K'); const before = await stock('WB-WMX-1K'); const min = prod('WB-WMX-1K').min_stock;
  const r = await imp([{ row: 2, ...a }], { mode: 'update', sync_stock: true });
  assert.equal(r.updated, 1); assert.equal(await stock('WB-WMX-1K'), before); assert.equal(prod('WB-WMX-1K').min_stock, min);
  assert.equal(prod('WB-WMX-1K').base_unit, 'gram');
  assert.deepEqual(await exp('WB-WMX-1K'), a);
});

const group = async (p) => { await as('owner'); return write('product_group', p); };
const list = async () => { await as('owner'); pos = await read('pos'); return pos.products; };
const vr = (variant, sku, price, stockv, extra = {}) => ({ variant, sku, barcode: '', price_retail: price, price_wholesale: 0, min: 2, cost: 50000, stock: stockv, ...extra });
const of = async (name) => (await list()).filter((p) => p.name.startsWith(name + ' - ')).sort((a, b) => a.sku.localeCompare(b.sku));

await t('varian: stok, harga, dan penjualan terpisah per varian', async () => {
  const g = await group({ name: 'Tinta Rubber', variants: [vr('Putih 1 Kg', 'TR-1', 85000, 20), vr('Hitam 1 Kg', 'TR-2', 80000, 15)] });
  let v = await of('Tinta Rubber');
  assert.deepEqual(v.map((p) => [p.variant_name, Number(p.stock), p.units[0].price_retail, p.group_id === g.group_id]), [['Putih 1 Kg', 20, 85000, true], ['Hitam 1 Kg', 15, 80000, true]]);
  await as('cashier'); pos = await read('pos'); await write('sale', sale('TR-2', 3, 80000, 240000));
  v = await of('Tinta Rubber'); assert.deepEqual(v.map((p) => Number(p.stock)), [20, 12]);
  await assert.rejects((as('cashier'), write('product_group', { name: 'x', variants: [vr('a', 'X-1', 1, 0)] })), /AKSES/);
  await assert.rejects(group({ name: 'Gagal', variants: [vr('A', 'G-1', 1, 0), vr('a', 'G-2', 1, 0)] }), /dua kali/);
  await assert.rejects(group({ name: 'Gagal', variants: [vr('A', 'G-1', 1, 0), vr('B', 'TR-1', 1, 0)] }), /SKU/);
  assert.ok(!(await list()).some((p) => p.sku === 'G-1'), 'gagal harus batal seluruhnya');
});

await t('hapus varian: berriwayat diarsipkan, tanpa riwayat dihapus; ganti nama induk ikut', async () => {
  let v = await of('Tinta Rubber');
  const keep = v.map((p) => ({ id: p.id, variant: p.variant_name, sku: p.sku, price_retail: p.units[0].price_retail, price_wholesale: 0, min: 2 }));
  await group({ group_id: v[0].group_id, name: 'Tinta Rubber', variants: [...keep, vr('Merah 1 Kg', 'TR-3', 90000, 10)] });
  v = await of('Tinta Rubber'); assert.equal(v.length, 3);
  await group({ group_id: v[0].group_id, name: 'Rubber Ink', variants: [keep[0]], remove: [v[1].id, v[2].id] });
  v = await of('Rubber Ink');
  assert.deepEqual(v.map((p) => [p.sku, p.archived, p.active, Number(p.stock)]), [['TR-1', false, true, 20], ['TR-2', true, false, 12]]);
  const r = await imp([row({ sku: 'TR-2', barcode: null })], { mode: 'update' }); assert.match(r.failed[0].message, /arsip/);
  await as('owner'); await write('product_state', { op: 'restore', ids: [v[1].id] });
  assert.equal((await of('Rubber Ink'))[1].active, true);
});

await t('produk lama menjadi varian tanpa kehilangan stok & riwayat', async () => {
  await list(); const old = prod('WB-BLK-1K'); const before = Number(old.stock);
  await group({ name: 'CMYK', variants: [{ id: old.id, variant: 'Black', sku: old.sku, price_retail: 105000, price_wholesale: 98000, min: 3 }, vr('Cyan', 'CM-2', 105000, 4)] });
  await list(); const now = prod('WB-BLK-1K');
  assert.deepEqual([now.id, Number(now.stock), now.base_unit, now.min_stock, now.name], [old.id, before, 'gram', old.min_stock, 'CMYK - Black']);
});

await t('sembunyikan tetap dihitung di stok; hapus berriwayat keluar dari ringkasan', async () => {
  await list(); const p = prod('IMP-1'); await as('owner'); const a = await read('stock_summary');
  await write('product_state', { op: 'hide', ids: [p.id] });
  assert.deepEqual(await read('stock_summary'), a);
  const r = await write('product_state', { op: 'delete', ids: [p.id] });
  assert.equal(r.archived, 1); assert.equal((await read('stock_summary')).units, a.units - 20);
  assert.ok((await read('report', { kind: 'stok' })).rows.every((x) => x.SKU !== 'IMP-1'));
  assert.equal(await exp('IMP-1'), undefined);
});

await t('stok unlimited: terjual tercatat tapi stok tetap; dimatikan kembali berkurang', async () => {
  const save = (p, o) => group({ group_id: p?.group_id, name: 'Jasa Afdruk', variants: [{ id: p?.id, variant: 'A3', sku: 'JS-A3', price_retail: 20000, price_wholesale: 0, cost: 5000, stock: 0, ...o }] });
  await as('owner'); const sum = await read('stock_summary');
  await save(null, { unlimited: true });
  let p = (await list()).find((x) => x.sku === 'JS-A3'); assert.equal(p.unlimited, true);
  await as('owner'); const sum2 = await read('stock_summary');
  assert.deepEqual([sum2.units, sum2.out, sum2.low, sum2.value, sum2.products], [sum.units, sum.out, sum.low, sum.value, sum.products + 1]);
  assert.ok(!(await read('pos')).notifications.some((n) => n.body.includes('Jasa Afdruk')));
  assert.equal((await read('report', { kind: 'stok' })).rows.find((r) => r.SKU === 'JS-A3').Stok, 'Unlimited');
  assert.equal((await exp('JS-A3')).stock, null);
  const sell = async () => { await as('cashier'); pos = await read('pos'); const s = sale('JS-A3', 3, 20000, 60000); await write('sale', s); return s; };
  const a = await sell(); assert.equal(await stock('JS-A3'), 0);
  await as('owner'); assert.equal((await read('report', { kind: 'stok' })).rows.find((r) => r.SKU === 'JS-A3').Terjual, 3);
  // matikan unlimited: retur/batal penjualan lama tidak boleh menambah stok
  await save(p, { unlimited: false });
  await as('owner'); await write('void', { sale_id: a.id, reason: 'uji', account_id: cash });
  assert.equal(await stock('JS-A3'), 0);
  await as('owner'); await write('stock', { kind: 'masuk', product_id: p.id, qty: 10, note: 'isi' });
  const b = await sell(); assert.equal(await stock('JS-A3'), 7);
  // dijual saat terbatas lalu dijadikan unlimited: batal tetap mengembalikan stok
  await save(p, { unlimited: true });
  await as('owner'); await write('void', { sale_id: b.id, reason: 'uji', account_id: cash });
  assert.equal(await stock('JS-A3'), 10);
});

await t('stok unlimited produk tanpa varian (jasa): tanpa stok awal, penjualan tidak mengurangi, riwayat lama utuh', async () => {
  const unit = [{ name: 'pcs', factor: 1, price_retail: 25000, price_wholesale: 25000 }];
  const base = { sku: 'JASA-1', barcode: '', name: 'Jasa Sablon', category_id: '', description: '', base_unit: 'pcs', image_path: null, active: true, units: unit };
  await as('owner'); const { id } = await write('product', { ...base, unlimited: true, min_stock: 0, opening_stock: 0, cost: 0 });
  const moves = async () => { await db.exec('reset role'); return (await db.query('select type, qty::float8 qty, skip_stock from app.stock_movements where product_id=$1 order by created_at', [id])).rows; };
  const get = async () => (await list()).find((x) => x.sku === 'JASA-1');
  let p = await get(); assert.deepEqual([p.unlimited, p.group_id, Number(p.stock)], [true, null, 0]);
  assert.deepEqual(await moves(), []);
  const sell = async () => { await as('cashier'); pos = await read('pos'); await write('sale', sale('JASA-1', 4, 25000, 100000)); };
  await sell(); assert.equal(await stock('JASA-1'), 0);
  const before = await moves(); assert.deepEqual(before, [{ type: 'penjualan', qty: -4, skip_stock: true }]);
  // ubah produk: matikan lalu nyalakan lagi; pergerakan lama tidak berubah
  await as('owner'); p = await get(); await write('product', { ...base, id, units: p.units, unlimited: false, min_stock: 2 });
  assert.deepEqual(await moves(), before);
  await as('owner'); await write('stock', { kind: 'masuk', product_id: id, qty: 10, note: 'isi' });
  await sell(); assert.equal(await stock('JASA-1'), 6);
  await as('owner'); p = await get(); await write('product', { ...base, id, units: p.units, unlimited: true, min_stock: 2 });
  await sell(); assert.equal(await stock('JASA-1'), 6);
  // simpan tanpa kolom unlimited (klien lama / impor) tidak mengubah pengaturan
  await as('owner'); p = await get(); await write('product', { ...base, id, units: p.units, min_stock: 2 });
  assert.equal((await get()).unlimited, true);
});

await t('varian dijadikan produk tunggal tetap bisa unlimited', async () => {
  const v = (o) => ({ variant: 'A', sku: 'GRP-A', price_retail: 1000, price_wholesale: 1000, cost: 0, stock: 0, ...o });
  await as('owner'); await group({ name: 'Grup Uji', variants: [v({}), v({ variant: 'B', sku: 'GRP-B' })] });
  let all = await list(); const a = all.find((x) => x.sku === 'GRP-A'), b = all.find((x) => x.sku === 'GRP-B');
  await as('owner'); await group({ group_id: a.group_id, single: true, name: 'Grup Uji', remove: [b.id], variants: [v({ id: a.id, variant: '', unlimited: true })] });
  all = await list(); const now = all.find((x) => x.sku === 'GRP-A'); assert.deepEqual([now.unlimited, now.group_id], [true, null]);
});

const tool = async (a, p = {}) => (await db.query('select public.owner_tools($1,$2::jsonb) r', [a, JSON.stringify(p)])).rows[0].r;

await t('saldo awal: hanya Owner, satu per akun, bisa diubah dengan riwayat, tidak dihitung ganda', async () => {
  await as('admin'); await assert.rejects(tool('opening_get'), /AKSES/);
  await as('owner'); const g = await tool('opening_get');
  const [kas, bank] = [g.accounts.find((a) => a.type === 'cash'), g.accounts.find((a) => a.type === 'bank')];
  const bal = async () => Object.fromEntries((await read('finance')).accounts.map((a) => [a.id, a.balance]));
  const before = await bal(); const today = (await db.query('select app.day(now())::text d')).rows[0].d;
  const date = g.first_entry && g.first_entry < today ? g.first_entry : today;
  await assert.rejects(write('cash', { kind: 'opening', account_id: kas.id, amount: 5000, note: 'dobel' }), /sudah ada/);
  await assert.rejects(tool('opening_set', { date: '2999-01-01', lines: [], note: 'x' }), /masa depan/);
  await assert.rejects(tool('opening_set', { date, lines: [{ account_id: kas.id, amount: 3000000 }], note: '' }), /Alasan/);
  await assert.rejects(tool('opening_set', { date, lines: [{ account_id: kas.id, amount: -1 }], note: 'x' }), /negatif/);
  await tool('opening_set', { date, lines: [{ account_id: kas.id, amount: 3000000 }, { account_id: bank.id, amount: bank.amount }], note: 'hitung ulang' });
  const after = await bal(); assert.equal(after[kas.id] - before[kas.id], 3000000 - kas.amount); assert.equal(after[bank.id], before[bank.id]);
  const h = (await tool('opening_get')); assert.equal(h.accounts.find((a) => a.id === kas.id).amount, 3000000);
  assert.deepEqual(h.history[0].data.lines.map((l) => [l.before, l.after]), [[kas.amount, 3000000]]); assert.equal(h.history[0].data.note, 'hitung ulang');
  await assert.rejects(tool('opening_set', { date, lines: [{ account_id: kas.id, amount: 3000000 }], note: 'x' }), /Tidak ada perubahan/);
  // audit: saldo awal di dalam periode masuk kolom Saldo Awal, bukan Masuk
  await as('owner'); const audit = await write('audit', { from: date, lines: [{ account_id: kas.id, actual: after[kas.id] }] });
  const l = audit.lines[0]; assert.equal(l.diff, 0); assert.equal(l.system, after[kas.id]);
  await db.exec('reset role');
  const sum = (await db.query("select coalesce(sum(amount),0)::int c from app.cash_entries where account_id=$1 and type<>'opening' and amount>0 and app.day(created_at)>=$2", [kas.id, date])).rows[0].c;
  assert.deepEqual([l.opening, l.in], [3000000, sum]);
  // bukan omzet/pendapatan
  await as('owner'); const rep = (await read('report', { kind: 'keuangan', from: date, to: today })).summary;
  assert.equal(rep['Pemasukan Lain'], (await db.query("select coalesce(sum(amount),0)::int c from app.cash_entries where type='income'")).rows[0].c);
});

await t('saldo awal: tanggal setelah transaksi pertama ditolak; baris ganda lama digabung', async () => {
  await db.exec('reset role'); const acc = (await db.query("select id from app.accounts where type='qris'")).rows[0].id;
  await db.query("insert into app.cash_entries(account_id,amount,type,note,created_at) values($1,100,'opening','a',now()),($1,200,'opening','b',now()),($1,50,'income','c',now()-interval '3 days')", [acc]);
  await as('owner'); const today = (await db.query('select app.day(now())::text d')).rows[0].d;
  await assert.rejects(tool('opening_set', { date: today, lines: [{ account_id: acc, amount: 500 }], note: 'x' }), /terhitung ganda/);
  const first = (await tool('opening_get')).first_entry;
  await tool('opening_set', { date: first, lines: [{ account_id: acc, amount: 500 }], note: 'gabung' });
  await db.exec('reset role');
  assert.deepEqual((await db.query("select amount::int a from app.cash_entries where account_id=$1 and type='opening' order by amount", [acc])).rows.map((r) => r.a), [0, 500]);
});

await t('impor pelanggan: lewati/perbarui duplikat WhatsApp, baris salah gagal, data lama utuh', async () => {
  await as('owner'); const old = (await read('partners')).customers.find((c) => c.name === 'Sablon Maju Jaya');
  const n = (await read('partners')).customers.length;
  const rows = [{ row: 2, name: 'Toko Baru', phone: '81299988877', address: 'Jl. A', note: 'vip' }, { row: 3, name: 'Nama Lain', phone: '+62 812-3456-7890', address: '', note: 'dari excel' },
    { row: 4, name: '', phone: '081200000001' }, { row: 5, name: 'Salah Nomor', phone: '123' }];
  await as('cashier'); await assert.rejects(tool('customer_import', { rows, mode: 'skip' }), /AKSES/);
  await as('admin'); let r = await tool('customer_import', { rows, mode: 'skip' });
  assert.deepEqual([r.created, r.updated, r.skipped, r.failed.map((f) => f.row)], [1, 0, 1, [4, 5]]);
  await as('owner'); let all = (await read('partners')).customers; assert.equal(all.length, n + 1);
  assert.equal(all.find((c) => c.id === old.id).name, 'Sablon Maju Jaya'); assert.equal(all.find((c) => c.name === 'Toko Baru').phone, '081299988877');
  r = await tool('customer_import', { rows, mode: 'update' }); assert.deepEqual([r.created, r.updated, r.skipped], [0, 2, 0]);
  all = (await read('partners')).customers; const now = all.find((c) => c.id === old.id);
  assert.deepEqual([all.length, now.name, now.note, now.address, now.price_type, now.total, now.phone], [n + 1, 'Nama Lain', 'dari excel', old.address, old.price_type, old.total, old.phone]);
  // ubah lewat formulir tanpa kolom catatan tidak menghapus catatan
  await write('partner', { type: 'customer', id: old.id, name: 'Sablon Maju Jaya', phone: old.phone, address: old.address, price_type: old.price_type });
  assert.equal((await read('partners')).customers.find((c) => c.id === old.id).note, 'dari excel');
});

await t('modal varian tersimpan bisa diubah; tanpa perubahan tidak tertimpa', async () => {
  await as('owner');
  const cost = async (id) => Number((await db.query('select avg_cost from app.product_costs where product_id=$1', [id])).rows[0].avg_cost);
  const g = (await write('product_group', { name: 'Uji Modal', variants: [
    { sku: 'UM-1', variant: 'A', price_retail: 5000, price_wholesale: 5000, cost: 1000, stock: 2 },
    { sku: 'UM-2', variant: 'B', price_retail: 6000, price_wholesale: 6000, cost: 2000, stock: 2 }] })).group_id;
  const [a, b] = (await db.query('select id from app.products where group_id=$1 order by sku', [g])).rows.map((r) => r.id);
  const save = (va, vb) => write('product_group', { group_id: g, name: 'Uji Modal', variants: [
    { id: a, sku: 'UM-1', variant: 'A', price_retail: 5000, price_wholesale: 5000, cost: 9, ...va },
    { id: b, sku: 'UM-2', variant: 'B', price_retail: 6500, price_wholesale: 6500, cost: 9, ...vb }] });
  await save({}, {});
  assert.deepEqual([await cost(a), await cost(b)], [1000, 2000]);
  await save({ set_cost: 1500 }, {});
  assert.deepEqual([await cost(a), await cost(b)], [1500, 2000]);
  await save({ set_cost: 0 }, { set_cost: 2500 });
  assert.deepEqual([await cost(a), await cost(b)], [0, 2500]);
  await assert.rejects(save({ set_cost: -1 }, {}), /negatif/);
  assert.equal(await cost(a), 0);
  assert.equal(Number((await db.query("select count(*) n from app.audit_logs where action='ubah_modal'")).rows[0].n), 3);
});
await t('urutan varian mengikuti input, bisa diubah, dan varian lama dipulihkan dari log', async () => {
  await as('owner');
  const names = async (g) => (await read('pos')).products.filter((p) => p.group_id === g).map((p) => p.variant_name);
  const v = (n, i) => ({ sku: 'UR-' + n, variant: n, price_retail: 1000 + i, price_wholesale: 1000 + i, cost: 1, stock: i });
  const g = (await write('product_group', { name: 'Uji Urutan', variants: ['Zeta', 'Alfa', 'Mika'].map(v) })).group_id;
  assert.deepEqual(await names(g), ['Zeta', 'Alfa', 'Mika']);
  const id = Object.fromEntries((await read('pos')).products.filter((p) => p.group_id === g).map((p) => [p.variant_name, p.id]));
  const keep = (n) => ({ id: id[n], sku: 'UR-' + n, variant: n, price_retail: 2000, price_wholesale: 2000 });
  await write('product_group', { group_id: g, name: 'Uji Urutan', variants: [keep('Mika'), keep('Zeta'), keep('Alfa'), v('Beta', 4)] });
  assert.deepEqual(await names(g), ['Mika', 'Zeta', 'Alfa', 'Beta']);
  // data sebelum kolom urutan ada: kosongkan, lalu jalankan ulang migrasi
  await db.query('update app.products set sort_order=null where group_id=$1', [g]);
  await db.exec(readFileSync('supabase/migrations/0018_urutan_varian.sql', 'utf8'));
  await as('owner');
  assert.deepEqual(await names(g), ['Zeta', 'Alfa', 'Mika', 'Beta']);
});
await t('pemulihan urutan: produk tunggal dijadikan varian, dan induk yang sudah ganti nama', async () => {
  await as('owner');
  const redo = async (g) => {
    await db.query('update app.products set sort_order=null where group_id=$1', [g]);
    await db.exec(readFileSync('supabase/migrations/0018_urutan_varian.sql', 'utf8'));
    await as('owner');
    return (await read('pos')).products.filter((p) => p.group_id === g).map((p) => p.variant_name);
  };
  const solo = (await write('product', { sku: 'SOLO-1', name: 'Lem Solo', base_unit: 'pcs', cost: 1, opening_stock: 1, units: [{ name: 'pcs', factor: 1, price_retail: 10, price_wholesale: 10 }] })).id;
  const g1 = (await write('product_group', { name: 'Lem Solo', variants: [{ id: solo, sku: 'SOLO-1', variant: 'Zz Kecil', price_retail: 10, price_wholesale: 10 },
    { sku: 'SOLO-2', variant: 'Aa Besar', price_retail: 20, price_wholesale: 20, cost: 1, stock: 1 }] })).group_id;
  assert.deepEqual(await redo(g1), ['Zz Kecil', 'Aa Besar']);
  const rows = ['Yy', 'Bb', 'Mm'].map((n) => ({ sku: 'RN-' + n, variant: n, price_retail: 10, price_wholesale: 10, cost: 1, stock: 2 }));
  const g2 = (await write('product_group', { name: 'Nama Lama', variants: rows })).group_id;
  const ids = (await read('pos')).products.filter((p) => p.group_id === g2);
  await write('product_group', { group_id: g2, name: 'Nama Ganti', variants: ids.map((p) => ({ id: p.id, sku: p.sku, variant: p.variant_name, price_retail: 10, price_wholesale: 10 })) });
  assert.deepEqual(await redo(g2), ['Yy', 'Bb', 'Mm']);
});
await t('semua peran membaca transaksi yang sama; aturan batal/retur/pelunasan Kasir tidak berubah', async () => {
  const month = { from: '2000-01-01', to: '2100-01-01' };
  const made = {};
  for (const role of ['owner', 'admin', 'cashier']) {
    await as(role);
    pos = await read('pos');
    const x = sale('WB-WMX-1K', 1, 105000, 105000, { number: `UJI-${role}-1` });
    await write('sale', x);
    const id = x.id;
    made[role] = id;
  }
  const seen = {};
  for (const role of ['owner', 'admin', 'cashier']) {
    await as(role);
    const list = await read('sales', month);
    seen[role] = { ids: list.map((s) => s.id).sort(), summary: (await read('sales_summary', month)).omzet, dash: (await read('dashboard', month)).revenue };
    for (const id of Object.values(made)) assert.ok(list.some((s) => s.id === id), `${role} tidak melihat transaksi`);
    const d = await read('sale', { id: made.owner });
    assert.equal(d.number, list.find((s) => s.id === made.owner).number);
    assert.equal(d.cashier_id, list.find((s) => s.id === made.owner).cashier_id);
  }
  assert.deepEqual(seen.cashier.ids, seen.owner.ids);
  assert.deepEqual(seen.admin.ids, seen.owner.ids);
  assert.equal(seen.cashier.summary, seen.owner.summary);
  assert.equal(seen.cashier.dash, seen.owner.dash);
  await as('cashier');
  assert.equal((await read('sales_summary', month)).net_profit, undefined);
  assert.equal((await read('dashboard', month)).gross, undefined);
  for (const [action, body] of [['void', { sale_id: made.owner, reason: 'x' }], ['return', { sale_id: made.owner, reason: 'x', lines: [] }], ['settle', { kind: 'piutang', ref_id: made.owner, amount: 1 }]])
    await assert.rejects(write(action, body), /Bukan transaksi Anda/);
});
await t('ubah produk: stok biasa & tiap varian tercatat penyesuaian; unlimited tidak dikurangi; data basi ditolak', async () => {
  await as('owner');
  const find = async (id) => (await read('pos')).products.find((p) => p.id === id);
  const moves = async (id) => (await db.query("select qty::float8 q, type, note from app.stock_movements where product_id=$1 and type='penyesuaian' order by id", [id])).rows;
  const row = (variant, extra) => ({ variant, sku: `STK-${variant}`, price_retail: 1000, price_wholesale: 1000, cost: 500, unlimited: false, ...extra });
  for (const n of [1, 3]) {
    const names = Array.from({ length: n }, (_, i) => `V${n}${i}`);
    const g = await write('product_group', { name: `Uji Stok ${n}`, variants: names.map((x) => row(x, { stock: 5 })), remove: [] });
    const items = (await read('pos')).products.filter((p) => p.group_id === g.group_id);
    const save = (patch) => write('product_group', { group_id: g.group_id, name: `Uji Stok ${n}`, remove: [], variants: items.map((p, i) => row(p.variant_name, { id: p.id, ...patch(p, i) })) });
    await save((p, i) => ({ stock_set: 10 + i, stock_seen: 5 }));
    for (const [i, p] of items.entries()) {
      assert.equal(Number((await find(p.id)).stock), 10 + i);
      assert.deepEqual(await moves(p.id), [{ q: 5 + i, type: 'penyesuaian', note: 'Ubah Produk' }]);
    }
    // tanpa stock_set = stok tidak disentuh; data basi membatalkan seluruh simpanan
    await save(() => ({}));
    assert.equal((await moves(items[0].id)).length, 1);
    await assert.rejects(save(() => ({ stock_set: 99, stock_seen: 5 })), /sudah berubah/);
    assert.equal(Number((await find(items[0].id)).stock), 10);
    await assert.rejects(save((p, i) => ({ stock_set: -1, stock_seen: 10 + i })), /negatif/);
  }
  // produk tanpa varian
  const made = await write('product', { sku: 'STK-SATU', name: 'Uji Satu', base_unit: 'pcs', cost: 500, opening_stock: 4, units: [{ name: 'pcs', factor: 1, price_retail: 1000, price_wholesale: 1000 }] });
  const edit = async (extra) => { const p = await find(made.id); return write('product', { ...p, ...extra }); };
  await edit({ stock_set: 1, stock_seen: 4 });
  assert.equal(Number((await find(made.id)).stock), 1);
  assert.equal((await moves(made.id))[0].q, -3);
  await as('cashier');
  await assert.rejects(write('product', { ...(await find(made.id)), stock_set: 50, stock_seen: 1 }), /AKSES|berhak/);
  await as('admin'); await edit({ stock_set: 7, stock_seen: 1 });
  // unlimited: angka stok tidak diubah formulir maupun penjualan
  await edit({ unlimited: true, stock_set: 100, stock_seen: 7 });
  assert.equal(Number((await find(made.id)).stock), 7);
  pos = await read('pos');
  await write('sale', sale('STK-SATU', 2, 1000, 2000));
  assert.equal(Number((await find(made.id)).stock), 7);
});

await t('pengaturan struk hanya Owner; tersimpan dan terbaca semua peran', async () => {
  await as('owner');
  const st = (await read('pos')).settings;
  const body = { ...st, logo: 'data:image/png;base64,AAAA', receipt: { title: 'NOTA', auto_print: true } };
  for (const r of ['admin', 'cashier']) { await as(r); await assert.rejects(write('receipt_settings', body), /AKSES/); }
  await as('owner'); await write('receipt_settings', body);
  await assert.rejects(write('receipt_settings', { ...body, logo: 'https://x/y.png' }), /Logo/);
  await as('cashier');
  const now = (await read('pos')).settings;
  assert.equal(now.receipt.title, 'NOTA'); assert.equal(now.logo, body.logo);
  await as('owner'); await write('settings', now);
  assert.equal((await read('pos')).settings.receipt.title, 'NOTA');
});

await t('mitra: hapus bila bersih, arsip bila berriwayat, transaksi utuh', async () => {
  await as('owner');
  const clean = (await write('partner', { type: 'customer', name: 'Tanpa Transaksi' })).id;
  assert.equal((await write('partner_state', { id: clean, type: 'customer', op: 'delete' })).archived, false);
  const used = (await write('partner', { type: 'customer', name: 'Punya Transaksi' })).id;
  pos = await read('pos');
  const p = pos.products.find((x) => !x.archived && !x.group_id && Number(x.stock) > 5 && x.units[0]);
  const s = sale(p.sku, 1, p.units[0].price_retail, p.units[0].price_retail, { customer_id: used });
  await write('sale', s);
  await as('cashier'); await assert.rejects(write('partner_state', { id: used, type: 'customer', op: 'delete' }), /AKSES/);
  await as('owner');
  assert.equal((await write('partner_state', { id: used, type: 'customer', op: 'delete' })).archived, true);
  assert.ok(!(await read('pos')).customers.some((c) => c.id === used));
  assert.equal((await read('sale', { id: s.id })).customer, 'Punya Transaksi');
  await write('partner_state', { id: used, type: 'customer', op: 'restore' });
  assert.ok((await read('pos')).customers.some((c) => c.id === used));
  const sup = (await read('partners')).suppliers;
  for (const x of sup) await write('partner_state', { id: x.id, type: 'supplier', op: 'delete' });
  const after = (await read('partners')).suppliers;
  assert.ok(after.every((x) => x.archived));
  assert.equal((await read('stock')).suppliers.length, 0);
});

await t('QA: audit tidak bisa dipalsukan, metode harus cocok akun', async () => {
  await as('cashier');
  await assert.rejects(write('session', { event: 'pembatalan' }), /tidak dikenal/);
  await assert.rejects(write('sale', sale('WB-WMX-1K', 1, 105000, 105000, { payments: [{ method: 'tunai', account_id: bank, amount: 105000 }] })), /tidak sesuai/);
});

await t('QA: pengajuan retur yang sama tidak menumpuk', async () => {
  await as('cashier'); const s = sale('WB-WMX-1K', 2, 105000, 210000); await write('sale', s);
  const d = await read('sale', { id: s.id }); const req = { sale_id: s.id, mode: 'uang', account_id: cash, reason: 'x', lines: [{ item_id: d.items[0].id, qty: 1, restock: true }] };
  assert.equal((await write('return', req)).approval_id, (await write('return', req)).approval_id);
});

await t('QA: perangkat bisa mengetahui hasil tinjauan sinkron miliknya saja', async () => {
  await as('cashier'); const s = sale('WB-WMX-1K', 1, 105000, 105000);
  await write('review', { sale: s, reason: 'uji' });
  assert.deepEqual(await read('review_status', { ids: [s.id] }), { [s.id]: 'open' });
  await as('admin'); assert.deepEqual(await read('review_status', { ids: [s.id] }), {});
  await as('owner'); await write('resolve_review', { id: s.id, accept: false });
  await as('cashier'); assert.deepEqual(await read('review_status', { ids: [s.id] }), { [s.id]: 'ignored' });
});

await t('QA: produk terjual & terlaris sudah dikurangi retur', async () => {
  await as('owner');
  const sold = async () => (await read('report', { kind: 'stok' })).rows.find((r) => r.SKU === 'PLS-MGT-1K').Terjual;
  const top = async () => (await read('dashboard')).top.reduce((a, x) => a + Number(x.total), 0);
  const s0 = await sold(), t0 = await top();
  const s = sale('PLS-MGT-1K', 3, 112000, 336000); await write('sale', s);
  const d = await read('sale', { id: s.id });
  await write('return', { sale_id: s.id, mode: 'uang', account_id: cash, reason: 'x', lines: [{ item_id: d.items[0].id, qty: 1, restock: false }] });
  assert.equal(await sold() - s0, 2 * Number(prod('PLS-MGT-1K').units[0].factor));
  assert.ok(await top() - t0 <= 224000);
});

await t('Kategori: tambah, ubah, hapus tanpa menghapus produk', async () => {
  await as('owner'); await write('category', { name: '  Uji   Kategori ' });
  const find = async (n) => (await read('pos')).categories.find((c) => c.name === n);
  const c = await find('Uji Kategori'); assert.ok(c);
  await assert.rejects(write('category', { name: 'uji kategori' }), /sudah dipakai/);
  await assert.rejects(write('category', { op: 'rename', id: c.id, name: 'TINTA' }), /sudah dipakai/);
  await write('category', { op: 'rename', id: c.id, name: 'Uji Baru' }); assert.ok(await find('Uji Baru'));
  const pid = (await read('pos')).products[0].id;
  await db.query('update app.products set category_id=$1 where id=$2', [c.id, pid]);
  const total = (await read('pos')).products.length;
  assert.equal((await write('category', { op: 'delete', id: c.id })).products, 1);
  const after = await read('pos');
  assert.equal(after.products.length, total); assert.equal(after.products.find((p) => p.id === pid).category_id, null); assert.equal(await find('Uji Baru'), undefined);
  await as('cashier');
  await assert.rejects(write('category', { name: 'x' }), /berhak/);
  await assert.rejects(write('category', { op: 'delete', id: after.categories[0].id }), /berhak/);
});

await t('WhatsApp: mati = tidak antre; aktif = invoice sekali per transaksi, pelunasan terpisah', async () => {
  const q = async () => (await db.query('select kind, status, phone, message, sale_id from app.wa_queue order by created_at')).rows;
  await as('owner'); await write('credit_approval', { active: false });
  const wa = async (a, p = {}) => (await db.query('select public.wa_admin($1,$2::jsonb) r', [a, JSON.stringify(p)])).rows[0].r;
  assert.equal((await q()).length, 0);
  await as('cashier'); await assert.rejects(wa('save', { active: true }), /AKSES/); await assert.rejects(wa('status'), /AKSES/);
  await as('owner'); await wa('save', { active: true });
  await as('cashier');
  const s = sale('PLS-MGT-1K', 2, 112000, 100000, { customer_id: cust });
  const req = uuid(); await write('sale', s, req); await write('sale', s, req); await write('sale', s);
  let rows = await q();
  assert.equal(rows.length, 1); assert.equal(rows[0].phone, '6281234567890');
  assert.match(rows[0].message, /Total: Rp224\.000/); assert.match(rows[0].message, /Sisa tagihan: Rp124\.000/); assert.match(rows[0].message, /Plastisol/); assert.doesNotMatch(rows[0].message, /\{[a-z]+\}/);
  await write('settle', { kind: 'piutang', ref_id: s.id, amount: 24000, account_id: cash, method: 'tunai' });
  rows = await q(); assert.equal(rows.length, 2); assert.equal(rows[1].kind, 'pelunasan'); assert.match(rows[1].message, /Rp24\.000/); assert.match(rows[1].message, /Sisa tagihan: Rp100\.000/);
  await assert.rejects(wa('send_invoice', { sale_id: s.id }), /antrean/);
});

await t('WhatsApp: ambil antrean, laporan hasil, coba ulang maks 3, berhenti langganan', async () => {
  const claim = async () => (await db.query('select public.wa_claim(10) r')).rows[0].r;
  const wa = async (a, p = {}) => (await db.query('select public.wa_admin($1,$2::jsonb) r', [a, JSON.stringify(p)])).rows[0].r;
  let got = await claim(); assert.equal(got.length, 2); assert.equal((await claim()).length, 0);
  await db.query('select public.wa_report($1,true,$2)', [got[0].id, 'ok']);
  for (let i = 0; i < 3; i++) { await db.query('select public.wa_report($1,false,$2,true)', [got[1].id, 'insufficient quota']); await claim(); }
  await as('owner');
  let st = await wa('status'); assert.equal(st.counts.terkirim, 1); assert.equal(st.counts.gagal, 1);
  await wa('retry', { id: got[1].id });
  await wa('optout', { customer_id: cust, value: true });
  st = await wa('status'); assert.equal(st.counts.batal, 1);
  await as('cashier'); const before = st.items.length;
  await write('sale', sale('PLS-MGT-1K', 1, 112000, 112000, { customer_id: cust }));
  await as('owner'); assert.equal((await wa('status')).items.length, before);
  await wa('optout', { customer_id: cust, value: false }); await wa('save', { active: false });
});

await t('reset data uji: wajib backup & konfirmasi, master utuh, bisa dipulihkan', async () => {
  const sql = (n) => readFileSync(new URL(`../supabase/reset/${n}.sql`, import.meta.url), 'utf8');
  const one = async (q) => (await db.query(q)).rows;
  await db.exec('create schema if not exists storage; create table if not exists storage.objects(id serial, bucket_id text, name text)');
  await as('owner');
  const snap = async (list) => { const o = {}; for (const x of list) o[x] = (await one(`select coalesce(jsonb_agg(to_jsonb(y) order by to_jsonb(y)::text), '[]') j from app.${x} y`))[0].j; return o; };
  const master = ['profiles','settings','devices','categories','products','product_units','product_costs','price_history','customers','suppliers','accounts','expense_categories','product_stock','wa_config'];
  const trx = ['sales','sale_items','sale_item_costs','sale_payments','sale_returns','purchases','purchase_items','purchase_payments','stock_movements','stock_opnames','cash_entries','cash_audits','approvals','sync_reviews','audit_logs','wa_queue'];
  const before = await snap(master), beforeTrx = await snap(trx);
  assert.ok(beforeTrx.sales.length > 5 && beforeTrx.audit_logs.length > 5);
  const rows = await db.exec(sql('1_hitung_data'));
  assert.ok(!rows.at(-1).rows.some((r) => r.kelompok === 'TIDAK DIKENAL'));
  const go = sql('3_reset_data_uji').replace("konfirmasi text := ''", "konfirmasi text := 'HAPUS DATA UJI'");
  await assert.rejects(db.exec(sql('3_reset_data_uji')), /Belum dikonfirmasi/);
  await assert.rejects(db.exec(go), /Backup tabel/);
  await db.exec(sql('2_backup'));
  await db.exec("insert into app.audit_logs(action) values ('susulan')");
  await assert.rejects(db.exec(go), /berubah sejak backup/);
  await db.exec('drop schema backup_reset cascade'); await db.exec(sql('2_backup'));
  let full = await snap(trx);
  const expected = await one(`select s.product_id, s.qty - coalesce((select sum(m.qty) from app.stock_movements m where m.product_id = s.product_id and m.type in ('penjualan','retur','pembatalan') and not m.skip_stock), 0) qty from app.product_stock s order by 1`);
  await db.exec(go);
  assert.deepEqual(await one('select product_id, qty from app.product_stock order by 1'), expected);
  await db.exec(sql('4_pulihkan'));
  assert.deepEqual(await snap(master), before);
  await db.exec('drop schema backup_reset cascade'); await db.exec(sql('2_backup'));
  full = await snap(trx);
  await db.exec(go.replace("stok text := 'kembalikan'", "stok text := 'pertahankan'"));
  assert.deepEqual(await snap(master), before);
  const after = await snap(trx);
  for (const x of trx) if (!['stock_movements','audit_logs'].includes(x)) assert.equal(after[x].length, 0, x);
  assert.equal(after.audit_logs.length, 1);
  assert.ok(after.stock_movements.every((m) => m.type === 'stok awal'));
  assert.equal((await one('select count(*)::int c from app.product_stock s where s.qty <> coalesce((select sum(qty) from app.stock_movements m where m.product_id = s.product_id), 0)'))[0].c, 0);
  await db.exec(sql('4_pulihkan'));
  const restored = await snap(trx);
  for (const x of trx) if (x !== 'audit_logs') assert.deepEqual(restored[x], full[x], x);
  assert.deepEqual(await snap(master), before);
  await db.exec(sql('2_backup').replace(/backup_reset/g, 'backup_lain'));
  await db.exec('drop schema backup_reset cascade'); await db.exec(sql('2_backup'));
  await db.exec(go.replace("stok text := 'kembalikan'", "stok text := 'nol'"));
  assert.equal((await one('select count(*)::int c from app.product_stock where qty <> 0'))[0].c, 0);
  await as('cashier'); await write('sale', sale('PLS-MGT-1K', 1, 112000, 112000, { customer_id: cust }));
  await assert.rejects(db.exec(sql('4_pulihkan')), /Sudah ada data baru/);
});

console.log(pass, 'uji lulus');
