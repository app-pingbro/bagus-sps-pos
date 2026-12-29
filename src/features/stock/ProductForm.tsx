import { Fragment, useRef, useState, useEffect } from 'react';
import { AlertTriangle, Infinity as InfinityIcon } from 'lucide-react';
import { usePos } from '../../App';
import { write } from '../../lib/store';
import { backend } from '../../lib/backend';
import { compress } from '../../lib/image';
import { Action, Field, FilePick, Modal, toast } from '../../components/ui';
import { qty, rp } from '../../lib/format';
import { fromPcs, groupName, pcs, pcsSize, toPcs } from '../../lib/stock';
import type { Product } from '../../lib/types';
import { VariantFields, blank, fromProduct, stockChange, withStock, type Variant } from './VariantFields';
import { Checked, NumberInput } from './fields';
import { autoSku, validate } from './validate';

export function ProductForm({ product, costs, focusId, onClose }: { product: Product | null; costs: Record<string, number>; focusId?: string; onClose: () => void }) {
  const { pos } = usePos();
  const cost = product ? costs[product.id] : 0;
  const siblings = product?.group_id ? pos.products.filter((x) => x.group_id === product.group_id && !x.archived) : product ? [product] : [];
  const [hasVariants, setHas] = useState(!!product?.group_id);
  const [variants, setVariants] = useState<Variant[]>(() => (product ? siblings.map((x) => fromProduct(x, costs)) : [blank()]));
  const [removed, setRemoved] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  const [p, set] = useState<any>(() => product ? { ...product, name: product.group_id ? groupName(product) : product.name, category_id: product.category_id ?? '' } : { sku: '', barcode: '', name: '', category_id: '', description: '', base_unit: 'pcs', image_path: null, active: true, cost: null, opening_stock: null, units: [{ name: '', factor: 1, price_retail: null, price_wholesale: null }] });
  // stok di formulir selalu diambil langsung dari server, bukan dari data tersimpan di perangkat
  const [latest, setLatest] = useState<Record<string, Product>>({});
  const [stockError, setStockError] = useState('');
  const loadStock = () => {
    setStockError('');
    backend().then((b) => b.read('pos')).then((d: any) => {
      const map: Record<string, Product> = Object.fromEntries(d.products.map((x: Product) => [x.id, x]));
      setLatest(map); setVariants((l) => l.map((v) => (v.id ? withStock(v, map[v.id]) : v)));
    }).catch(() => setStockError('Stok terbaru gagal dimuat.'));
  };
  useEffect(() => { if (product) loadStock(); }, []);
  // produk tanpa varian memakai baris pertama, sehingga angkanya ikut bila diubah menjadi bervarian
  const own = product && !product.group_id ? variants.find((v) => v.id === product.id) : undefined;
  const setOwnStock = (stock: number | null) => setVariants((l) => l.map((v) => (v.id === product!.id ? { ...v, stock } : v)));
  // dibuka dari baris varian: langsung ke varian itu
  useEffect(() => {
    if (!focusId) return;
    const t = setTimeout(() => {
      const el = form.current?.querySelector<HTMLElement>(`[data-variant="${focusId}"]`);
      el?.scrollIntoView({ block: 'center' }); el?.querySelector('input')?.focus({ preventScroll: true });
    }, 80);
    return () => clearTimeout(t);
  }, [focusId]);
  // nilai stok & modal di formulir selalu per pcs; disimpan dalam satuan dasar
  const sizeNow = String(p.base_unit).trim().toLowerCase() === 'pcs' ? 1 : Number(p.units[0]?.factor || 1);
  const [min, setMin] = useState<number | null>(() => (product ? toPcs(product.min_stock, pcsSize(product)) : null));
  // kolom opsional yang kosong: stok minimum = 0, harga grosir = harga jual
  const payload = () => ({ ...p,
    units: p.units.map((u: any) => ({ ...u, name: u.name || String(p.base_unit).trim(), price_wholesale: u.price_wholesale || u.price_retail })),
    unlimited: !!p.unlimited,
    min_stock: p.unlimited ? product?.min_stock ?? 0 : product && sizeNow === pcsSize(product) && min === toPcs(product.min_stock, sizeNow) ? product.min_stock : fromPcs(min ?? 0, sizeNow),
    ...(product ? stockChange(own, latest[product.id], !!p.unlimited) : {}),
    ...(product ? {} : { opening_stock: p.unlimited ? 0 : fromPcs(p.opening_stock, sizeNow), cost: p.cost / sizeNow }) });
  const unit = (i: number, v: object) => set({ ...p, units: p.units.map((u: any, j: number) => (j === i ? { ...u, ...v } : u)) });
  const text = (k: string, label: string, required = false) => <Checked label={label} required={required} error={errors[k]}><input className="input" autoComplete="off" value={p[k] ?? ''} onChange={(e) => set({ ...p, [k]: e.target.value })} /></Checked>;
  // nonaktifkan varian hanya bila tersisa satu
  const toggle = (on: boolean) => {
    if (!on && variants.length > 1 && product) return toast('Hapus varian lain dulu sampai tersisa satu', 'warn');
    setHas(on);
  };
  // setelah percobaan simpan pertama, pesan salah diperbarui sambil mengetik
  const grouped = hasVariants || !!product?.group_id;
  const problems = tried ? validate(p, { isNew: !product, grouped, variants, products: pos.products, ownId: product?.id }) : [];
  const errors: Record<string, string> = Object.fromEntries(problems.map((x) => [x.key, x.message]));
  const focusFirst = () => requestAnimationFrame(() => {
    const el = form.current?.querySelector<HTMLElement>('.invalid input, .invalid select');
    el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: 'center' });
  });
  const save = async () => {
    setTried(true);
    if (validate(p, { isNew: !product, grouped, variants, products: pos.products, ownId: product?.id }).length) return focusFirst();
    if (!grouped) { await write('product', payload()); toast('Produk disimpan'); return onClose(); }
    if (removed.length && !window.confirm(`Hapus ${removed.length} varian? Varian yang sudah punya riwayat akan diarsipkan.`)) return;
    const used = new Set([...pos.products.map((x) => x.sku), ...variants.map((v) => v.sku)].filter(Boolean).map((x) => x.toLowerCase()));
    await write('product_group', { group_id: product?.group_id ?? undefined, single: !hasVariants, name: p.name, category_id: p.category_id, description: p.description, image_path: p.image_path, remove: removed,
      variants: variants.map((row) => { const { key: _k, old, cost, stock, price_retail, ...v } = row; return { ...v,
        ...(v.id ? stockChange(row, latest[v.id], v.unlimited) : {}),
        sku: v.sku || autoSku(p.name, v.variant, used), price_retail,
        // grosir tidak ada di formulir: ikut harga jual, kecuali sebelumnya memang diatur berbeda
        price_wholesale: old && old.wholesale !== old.retail ? old.wholesale : price_retail,
        cost: cost ?? 0, stock: v.unlimited ? 0 : stock ?? 0,
        // modal varian lama hanya dikirim bila benar-benar diubah, agar rata-rata dari Pembelian tidak tertimpa
        ...(old && cost !== null && cost !== old.cost ? { set_cost: cost } : {}) }; }) });
    toast('Produk disimpan'); onClose();
  };
  // stok berubah di server saat formulir terbuka: tampilkan angka baru agar bisa disimpan ulang
  const submit = () => save().catch((e) => { if (product && /sudah berubah/.test(e.message)) loadStock(); throw e; });
  return (
    <Modal wide title={product ? 'Ubah Produk' : 'Produk Baru'} onClose={onClose} footer={<><button type="button" className="btn" onClick={onClose}>Batal</button>
      <Action run={submit}>Simpan Produk</Action></>}>
      <div ref={form} className="product-form">
      {problems.length > 0 && <div className="alert red form-problems" role="alert"><AlertTriangle size={16} /><div><b>{problems.length} kolom belum lengkap atau salah:</b>
        <ul>{problems.slice(0, 5).map((x) => <li key={x.key}>{x.where}: {x.message.toLowerCase()}</li>)}{problems.length > 5 && <li>dan {problems.length - 5} lainnya</li>}</ul></div></div>}
      <label className="check"><input type="checkbox" checked={hasVariants} onChange={(e) => toggle(e.target.checked)} /> Produk Memiliki Varian</label>
      <div className="two">{text('name', 'Nama produk', true)}{!hasVariants && !product?.group_id && <>{text('sku', 'SKU', true)}{text('barcode', 'Barcode (opsional)')}</>}
        <Field label="Kategori"><select className="input" value={p.category_id} onChange={(e) => set({ ...p, category_id: e.target.value })}><option value="">—</option>{pos.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        {!hasVariants && !product?.group_id && <>
        <Checked label="Satuan dasar" required hint="gram, ml, meter, atau pcs" error={errors.base_unit}><input className="input" autoComplete="off" value={p.base_unit} disabled={!!product} onChange={(e) => set({ ...p, base_unit: e.target.value })} /></Checked>
        {!p.unlimited && <Checked label="Stok minimum (pcs)" hint={sizeNow === 1 ? undefined : `1 pcs = ${qty(sizeNow)} ${p.base_unit} `}><NumberInput value={min} onChange={setMin} /></Checked>}
        {!product && <><Checked label="Harga modal per PCS" required error={errors.cost}><NumberInput money value={p.cost} onChange={(v) => set({ ...p, cost: v })} /></Checked>
          {!p.unlimited && <Checked label="Stok awal (pcs)" required error={errors.opening_stock}><NumberInput value={p.opening_stock} onChange={(v) => set({ ...p, opening_stock: v })} /></Checked>}</>}
        {product && !p.unlimited && <Checked label="Stok (pcs)" required error={errors.stock} hint={sizeNow === 1 ? undefined : `1 pcs = ${qty(sizeNow)} ${p.base_unit} `}>
          {own?.old?.raw === undefined ? <input className="input" value={stockError ? '—' : 'Memuat…'} disabled /> : <NumberInput value={own.stock} onChange={setOwnStock} />}</Checked>}
        </>}
      </div>
      {stockError && <div className="alert amber">{stockError} <button type="button" className="btn" onClick={loadStock}>Coba lagi</button></div>}
      {!grouped && <div className="unlimited-row">
        <button type="button" className={`btn unlimited ${p.unlimited ? 'on' : ''}`} aria-pressed={!!p.unlimited} onClick={() => set({ ...p, unlimited: !p.unlimited })}><InfinityIcon size={16} /> Stok Unlimited: {p.unlimited ? 'Aktif' : 'Nonaktif'}</button>
        <small className="muted">{p.unlimited ? 'Penjualan tidak mengurangi stok. Stok awal dan stok minimum tidak perlu diisi.' : product ? 'Perubahan stok dicatat sebagai penyesuaian stok.' : 'Aktifkan untuk jasa atau produk yang stoknya tidak perlu dihitung.'}</small>
      </div>}
      {product && !hasVariants && !product.group_id && <p className="muted small">Harga modal rata-rata saat ini: {rp(Number(cost ?? 0) * sizeNow)} per pcs. Berubah otomatis lewat pembelian.</p>}
      {text('description', 'Deskripsi')}
      <FilePick label="Foto produk" hint="Dikompres otomatis" name={p.image_path ? 'Foto terpasang' : undefined} onPick={async (f) => {
        try { const path = await (await backend()).upload('products', `${crypto.randomUUID()}.jpg`, await compress(f, 600)); set((v: any) => ({ ...v, image_path: path })); toast('Foto terunggah'); } catch (e: any) { toast(e.message, 'error'); } }} />
      {grouped && <VariantFields variants={variants} errors={errors} onChange={setVariants} onRemove={(v) => { if (v.id) setRemoved((r) => [...r, v.id!]); setVariants((l) => l.filter((x) => x.key !== v.key)); }} canAdd={hasVariants} />}
      {!grouped && <div className="two">{p.units.map((u: any, i: number) => { const of = p.units.length > 1 ? ` per ${u.name}` : ''; return <Fragment key={u.id ?? i}>
        <Checked label={`Harga Jual${of}`} required error={errors[`u${i}.price`]}><NumberInput money value={u.price_retail} onChange={(v) => unit(i, { price_retail: v })} /></Checked>
        <Checked label={`Harga grosir${of}`}><NumberInput money placeholder="= Harga Jual" value={u.price_wholesale} onChange={(v) => unit(i, { price_wholesale: v })} /></Checked></Fragment>; })}</div>}
      {product && !hasVariants && !product.group_id && <label className="check"><input type="checkbox" checked={p.active} onChange={(e) => set({ ...p, active: e.target.checked })} /> Tampil di Kasir</label>}
      </div>
    </Modal>
  );
}
