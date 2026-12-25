import { useState } from 'react';
import { Plus, Trash2, Upload, Download, FileSpreadsheet } from 'lucide-react';
import { usePos } from '../App';
import { useData, useStatus, write } from '../lib/store';
import { StockCards } from '../features/stock/StockCards';
import { ImportModal } from '../features/stock/ImportModal';
import { fromPcs, pcs, pcsSize, toPcs } from '../lib/stock';
import { downloadTemplate, exportProducts } from '../lib/productExcel';
import { backend } from '../lib/backend';
import { compress } from '../lib/image';
import { Action, Badge, Field, FilePick, Modal, Money, ProofLink, Table, Tabs, toast } from '../components/ui';
import { day, fDate, fDateTime, qty, rp } from '../lib/format';
import type { Product } from '../lib/types';

const TABS = ['Produk', 'Pembelian', 'Opname & Penyesuaian', 'Pergerakan', 'Kategori'] as const;

export default function Stock() {
  const { pos } = usePos();
  const { online, pending } = useStatus();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Produk');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Product | 'new' | null>(null);
  const [buy, setBuy] = useState(false);
  const [pay, setPay] = useState<any>(null);
  const [cat, setCat] = useState('');
  const [importing, setImporting] = useState(false);
  const { data } = useData('stock');
  const exportAll = async () => {
    try { await exportProducts(await (await backend()).read('stock_export'), day()); toast('Data produk diunduh'); }
    catch (e: any) { toast(/fetch|network/i.test(e.message) ? 'Export membutuhkan koneksi internet' : e.message, 'error'); }
  };
  const catName = (id: string | null) => pos.categories.find((c) => c.id === id)?.name ?? '—';
  const list = pos.products.filter((p) => `${p.name} ${p.sku} ${catName(p.category_id)}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="stack">
      <StockCards />
      <Tabs items={TABS} value={tab} onChange={setTab} />
      {tab === 'Produk' && <>
        <div className="toolbar"><input className="input grow" placeholder="Cari produk, SKU, kategori…" aria-label="Cari" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="button" className="btn primary" disabled={!online} onClick={() => setEdit('new')}><Plus size={18} /> Tambah Produk</button></div>
        <div className="excel-actions">
          <button type="button" className="btn" disabled={!online || !data} onClick={() => setImporting(true)}><Upload size={16} /> Import Excel</button>
          <button type="button" className="btn" disabled={!online} onClick={exportAll}><Download size={16} /> Export Excel</button>
          <button type="button" className="btn" onClick={() => downloadTemplate()}><FileSpreadsheet size={16} /> Template Excel</button></div>
        <div className="card"><Table head={['SKU', 'Produk', 'Kategori', 'Stok', 'Stok minimum', 'Modal / pcs', 'Harga eceran', 'Status']}
          rows={list.map((p) => ({ key: p.id, onClick: () => setEdit(p), cells: [<span className="mono small">{p.sku}</span>, <b>{p.name}</b>, catName(p.category_id), <span className="mono">{pcs(p.stock, pcsSize(p))}</span>, <span className="mono muted">{pcs(p.min_stock, pcsSize(p))}</span>, <span className="mono">{data ? rp(Number(data.costs[p.id] ?? 0) * pcsSize(p)) : '…'}</span>,
            <span className="mono">{p.units[0] ? `${rp(p.units[0].price_retail)} / ${p.units[0].name}` : '—'}</span>,
            !p.active ? <Badge value="Nonaktif" /> : Number(p.stock) <= 0 ? <Badge value="Habis" tone="red" /> : Number(p.stock) <= p.min_stock ? <Badge value="Menipis" tone="amber" /> : <Badge value="Aman" tone="green" />] }))} /></div>
      </>}
      {tab === 'Pembelian' && <>
        <div className="toolbar"><span /><button type="button" className="btn primary" disabled={!online} onClick={() => setBuy(true)}><Plus size={18} /> Catat Pembelian</button></div>
        <div className="card"><Table loading={!data} head={['Nomor', 'Tanggal', 'Supplier', 'Total', 'Sisa hutang', 'Nota', '']}
          rows={(data?.purchases ?? []).map((b: any) => ({ key: b.id, cells: [<span className="mono small">{b.number}</span>, fDate(b.date), b.supplier, <span className="mono">{rp(b.total)}</span>, <span className="mono">{rp(b.due)}</span>, <ProofLink path={b.proof_path} />,
            b.due > 0 ? <button type="button" className="btn" disabled={!online} onClick={() => setPay(b)}>Bayar Hutang</button> : <Badge value="Lunas" />] }))} /></div>
      </>}
      {tab === 'Opname & Penyesuaian' && <Adjust blocked={!online || pending > 0} />}
      {tab === 'Pergerakan' && <div className="card"><Table loading={!data} head={['Waktu', 'Produk', 'Jenis', 'Jumlah', 'Catatan']}
        rows={(data?.movements ?? []).map((m: any) => ({ key: String(m.id), cells: [fDateTime(m.created_at), m.name, m.type, <b className="mono">{m.qty > 0 ? '+' : ''}{pcs(m.qty, Number(m.size || 1))}</b>, m.note] }))} /></div>}
      {tab === 'Kategori' && <div className="card pad"><div className="row"><input className="input" placeholder="Kategori baru" aria-label="Kategori baru" value={cat} onChange={(e) => setCat(e.target.value)} />
        <Action disabled={!cat.trim()} run={async () => { await write('category', { name: cat }); setCat(''); toast('Kategori disimpan'); }}>Tambah</Action></div>
        {pos.categories.map((c) => <div className="sum" key={c.id}><span>{c.name}</span><span className="muted">{pos.products.filter((p) => p.category_id === c.id).length} produk</span></div>)}</div>}
      {edit && <ProductForm product={edit === 'new' ? null : edit} cost={edit !== 'new' ? data?.costs[edit.id] : 0} onClose={() => setEdit(null)} />}
      {importing && data && <ImportModal costs={data.costs} onClose={() => setImporting(false)} />}
      {buy && data && <PurchaseForm suppliers={data.suppliers} onClose={() => setBuy(false)} />}
      {pay && <PayDebt bill={pay} onClose={() => setPay(null)} />}
    </div>
  );
}

function ProductForm({ product, cost, onClose }: { product: Product | null; cost?: number; onClose: () => void }) {
  const { pos } = usePos();
  const [p, set] = useState<any>(() => product ? { ...product, category_id: product.category_id ?? '' } : { sku: '', barcode: '', name: '', category_id: '', description: '', base_unit: 'pcs', min_stock: 0, image_path: null, active: true, cost: 0, opening_stock: 0, units: [{ name: 'pcs', factor: 1, price_retail: 0, price_wholesale: 0 }] });
  // nilai stok & modal di formulir selalu per pcs; disimpan dalam satuan dasar
  const sizeNow = String(p.base_unit).trim().toLowerCase() === 'pcs' ? 1 : Number(p.units[0]?.factor || 1);
  const [min, setMin] = useState(() => (product ? toPcs(product.min_stock, pcsSize(product)) : 0));
  const payload = () => ({ ...p,
    min_stock: product && sizeNow === pcsSize(product) && min === toPcs(product.min_stock, sizeNow) ? product.min_stock : fromPcs(min, sizeNow),
    ...(product ? {} : { opening_stock: fromPcs(p.opening_stock, sizeNow), cost: p.cost / sizeNow }) });
  const unit = (i: number, v: object) => set({ ...p, units: p.units.map((u: any, j: number) => (j === i ? { ...u, ...v } : u)) });
  const text = (k: string, label: string) => <Field label={label}><input className="input" value={p[k] ?? ''} onChange={(e) => set({ ...p, [k]: e.target.value })} /></Field>;
  return (
    <Modal wide title={product ? 'Ubah Produk' : 'Produk Baru'} onClose={onClose} footer={<><button type="button" className="btn" onClick={onClose}>Batal</button>
      <Action run={async () => { await write('product', payload()); toast('Produk disimpan'); onClose(); }}>Simpan Produk</Action></>}>
      <div className="two">{text('name', 'Nama produk')}{text('sku', 'SKU')}{text('barcode', 'Barcode (opsional)')}
        <Field label="Kategori"><select className="input" value={p.category_id} onChange={(e) => set({ ...p, category_id: e.target.value })}><option value="">—</option>{pos.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Satuan dasar" hint="gram, ml, meter, atau pcs"><input className="input" value={p.base_unit} disabled={!!product} onChange={(e) => set({ ...p, base_unit: e.target.value })} /></Field>
        <Field label="Stok minimum (pcs)" hint={sizeNow === 1 ? undefined : `1 pcs = ${qty(sizeNow)} ${p.base_unit} (isi satuan jual pertama)`}><input className="input mono" type="number" min="0" step="any" value={min} onChange={(e) => setMin(Number(e.target.value))} /></Field>
        {!product && <><Field label="Harga modal per pcs (Rp)"><input className="input mono" type="number" min="0" step="any" value={p.cost} onChange={(e) => set({ ...p, cost: Number(e.target.value) })} /></Field>
          <Field label="Stok awal (pcs)"><input className="input mono" type="number" step="any" value={p.opening_stock} onChange={(e) => set({ ...p, opening_stock: Number(e.target.value) })} /></Field></>}
      </div>
      {product && <p className="muted small">Harga modal rata-rata saat ini: {rp(Number(cost ?? 0) * sizeNow)} per pcs. Berubah otomatis lewat pembelian.</p>}
      {text('description', 'Deskripsi')}
      <FilePick label="Foto produk" hint="Dikompres otomatis" name={p.image_path ? 'Foto terpasang' : undefined} onPick={async (f) => {
        try { const path = await (await backend()).upload('products', `${crypto.randomUUID()}.jpg`, await compress(f, 600)); set((v: any) => ({ ...v, image_path: path })); toast('Foto terunggah'); } catch (e: any) { toast(e.message, 'error'); } }} />
      <h3>Satuan jual</h3>
      {p.units.map((u: any, i: number) => <div className="unitrow" key={u.id ?? i}>
        <Field label="Nama satuan"><input className="input" value={u.name} onChange={(e) => unit(i, { name: e.target.value })} /></Field>
        <Field label={`Isi (${p.base_unit})`}><input className="input mono" type="number" min="0" step="any" value={u.factor} onChange={(e) => unit(i, { factor: Number(e.target.value) })} /></Field>
        <Field label="Harga eceran"><Money value={u.price_retail} onChange={(v) => unit(i, { price_retail: v })} /></Field>
        <Field label="Harga grosir"><Money value={u.price_wholesale} onChange={(v) => unit(i, { price_wholesale: v })} /></Field>
        <button type="button" className="btn icon ghost" aria-label="Hapus satuan" disabled={p.units.length === 1} onClick={() => set({ ...p, units: p.units.filter((_: any, j: number) => j !== i) })}><Trash2 size={16} /></button></div>)}
      <button type="button" className="btn" onClick={() => set({ ...p, units: [...p.units, { name: '', factor: 1, price_retail: 0, price_wholesale: 0 }] })}><Plus size={16} /> Satuan</button>
      {product && <label className="check"><input type="checkbox" checked={p.active} onChange={(e) => set({ ...p, active: e.target.checked })} /> Produk aktif (tampil di Kasir)</label>}
    </Modal>
  );
}

function PurchaseForm({ suppliers, onClose }: { suppliers: { id: string; name: string }[]; onClose: () => void }) {
  const { pos } = usePos();
  const units = pos.products.filter((p) => p.active).flatMap((p) => p.units.map((u) => ({ id: u.id, label: `${p.name} — ${u.name}` })));
  const [h, set] = useState({ number: '', date: day(), supplier_id: suppliers[0]?.id ?? '', paid: 0, account_id: pos.accounts[0]?.id, note: '', proof_path: '' });
  const [lines, setLines] = useState([{ unit_id: units[0]?.id ?? '', qty: 1, price: 0 }]);
  const total = lines.reduce((s, l) => s + Math.round(l.qty * l.price), 0);
  const line = (i: number, v: object) => setLines(lines.map((l, j) => (j === i ? { ...l, ...v } : l)));
  return (
    <Modal wide title="Catat Pembelian" onClose={onClose} footer={<><div>Total <b className="mono">{rp(total)}</b></div>
      <Action disabled={!h.supplier_id || !lines.length || h.paid > total} run={async () => { await write('purchase', { ...h, lines }); toast('Pembelian dicatat, stok bertambah'); onClose(); }}>Simpan Pembelian</Action></>}>
      {!suppliers.length && <div className="alert amber">Tambahkan supplier dulu di menu Mitra & Pelanggan.</div>}
      <div className="two">
        <Field label="Supplier"><select className="input" value={h.supplier_id} onChange={(e) => set({ ...h, supplier_id: e.target.value })}>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Nomor nota"><input className="input" placeholder="Otomatis bila kosong" value={h.number} onChange={(e) => set({ ...h, number: e.target.value })} /></Field>
        <Field label="Tanggal"><input type="date" className="input" value={h.date} onChange={(e) => set({ ...h, date: e.target.value })} /></Field></div>
      {lines.map((l, i) => <div className="unitrow buy" key={i}>
        <Field label="Barang & satuan"><select className="input" value={l.unit_id} onChange={(e) => line(i, { unit_id: e.target.value })}>{units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</select></Field>
        <Field label="Jumlah"><input className="input mono" type="number" min="0" step="any" value={l.qty || ''} onChange={(e) => line(i, { qty: Number(e.target.value) })} /></Field>
        <Field label="Harga beli / satuan"><Money value={l.price} onChange={(v) => line(i, { price: v })} /></Field>
        <button type="button" className="btn icon ghost" aria-label="Hapus baris" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 size={16} /></button></div>)}
      <button type="button" className="btn" onClick={() => setLines([...lines, { unit_id: units[0]?.id ?? '', qty: 1, price: 0 }])}><Plus size={16} /> Barang</button>
      <div className="two"><Field label="Dibayar sekarang" hint="Sisanya menjadi hutang"><Money value={h.paid} onChange={(v) => set({ ...h, paid: v })} /></Field>
        <Field label="Dari akun"><select className="input" value={h.account_id} onChange={(e) => set({ ...h, account_id: e.target.value })}>{pos.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field></div>
      <FilePick label="Foto nota" hint="Opsional" name={h.proof_path ? 'Nota terunggah' : undefined} onPick={async (f) => { try { const path = await (await backend()).upload('proofs', `${crypto.randomUUID()}.jpg`, await compress(f)); set((v) => ({ ...v, proof_path: path })); } catch (e: any) { toast(e.message, 'error'); } }} />
    </Modal>
  );
}

function PayDebt({ bill, onClose }: { bill: any; onClose: () => void }) {
  const { pos } = usePos();
  const [amount, setAmount] = useState<number>(bill.due);
  const [account, setAccount] = useState(pos.accounts[0]?.id);
  return (
    <Modal title="Bayar Hutang" sub={`${bill.number} · ${bill.supplier}`} onClose={onClose} footer={<><button type="button" className="btn" onClick={onClose}>Batal</button>
      <Action run={async () => { await write('settle', { kind: 'hutang', ref_id: bill.id, amount, account_id: account }); toast('Pembayaran dicatat'); onClose(); }}>Bayar {rp(amount)}</Action></>}>
      <Field label="Nominal"><Money value={amount} onChange={setAmount} /></Field>
      <Field label="Dari akun"><select className="input" value={account} onChange={(e) => setAccount(e.target.value)}>{pos.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
    </Modal>
  );
}

function Adjust({ blocked }: { blocked: boolean }) {
  const { pos } = usePos();
  const products = pos.products.filter((p) => p.active);
  const [kind, setKind] = useState('penyesuaian');
  const [pid, setPid] = useState(products[0]?.id ?? '');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [count, setCount] = useState<Record<string, string>>({});
  const p = products.find((x) => x.id === pid);
  return (
    <>
      {blocked && <div className="alert amber">Opname dan penyesuaian hanya bisa dilakukan online setelah semua antrean perangkat terkirim.</div>}
      <div className="card pad"><h2>Barang masuk, keluar, atau penyesuaian</h2>
        <div className="two">
          <Field label="Jenis"><select className="input" value={kind} onChange={(e) => setKind(e.target.value)}><option value="masuk">Barang masuk</option><option value="keluar">Barang keluar</option><option value="penyesuaian">Penyesuaian (+/−)</option></select></Field>
          <Field label="Produk"><select className="input" value={pid} onChange={(e) => setPid(e.target.value)}>{products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
          <Field label="Jumlah (pcs)"><input className="input mono" type="number" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Alasan"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
        <Action disabled={blocked || !Number(amount) || !note.trim()} run={async () => {
          const n = fromPcs(Number(amount), pcsSize(p!));
          await write('stock', { kind, product_id: pid, qty: kind === 'keluar' ? -Math.abs(n) : kind === 'masuk' ? Math.abs(n) : n, note }); toast('Stok diperbarui'); setAmount(''); setNote('');
        }}>Simpan</Action></div>
      <div className="card pad"><h2>Stock opname</h2><p className="muted">Isi jumlah fisik hanya untuk barang yang dihitung.</p>
        {products.map((x) => <div className="retline" key={x.id}><span>{x.name}<small className="muted"> sistem: {pcs(x.stock, pcsSize(x))}</small></span>
          <input className="input mono" type="number" step="any" placeholder="Fisik (pcs)" aria-label={`Jumlah fisik ${x.name}`} value={count[x.id] ?? ''} onChange={(e) => setCount({ ...count, [x.id]: e.target.value })} />
          <span className="mono small">{count[x.id] ? qty(Number(count[x.id]) - toPcs(x.stock, pcsSize(x))) : ''}</span></div>)}
        <Action disabled={blocked || !Object.values(count).some((v) => v !== '')} run={async () => {
          await write('stock', { kind: 'opname', note: `Opname ${fDate(new Date())}`, lines: Object.entries(count).filter(([, v]) => v !== '').map(([product_id, v]) => {
            const x = products.find((i) => i.id === product_id)!, size = pcsSize(x);
            return { product_id, actual: Number(v) === toPcs(x.stock, size) ? Number(x.stock) : fromPcs(Number(v), size) };
          }) });
          toast('Opname disimpan'); setCount({});
        }}>Simpan Opname</Action></div>
    </>
  );
}
