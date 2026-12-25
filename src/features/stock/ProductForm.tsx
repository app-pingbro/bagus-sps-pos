import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { usePos } from '../../App';
import { write } from '../../lib/store';
import { backend } from '../../lib/backend';
import { compress } from '../../lib/image';
import { Action, Field, FilePick, Modal, Money, toast } from '../../components/ui';
import { qty, rp } from '../../lib/format';
import { fromPcs, groupName, pcs, pcsSize, toPcs } from '../../lib/stock';
import type { Product } from '../../lib/types';
import { VariantFields, blank, fromProduct, type Variant } from './VariantFields';

export function ProductForm({ product, costs, onClose }: { product: Product | null; costs: Record<string, number>; onClose: () => void }) {
  const { pos } = usePos();
  const cost = product ? costs[product.id] : 0;
  const siblings = product?.group_id ? pos.products.filter((x) => x.group_id === product.group_id && !x.archived) : product ? [product] : [];
  const [hasVariants, setHas] = useState(!!product?.group_id);
  const [variants, setVariants] = useState<Variant[]>(() => (product ? siblings.map((x) => fromProduct(x, costs)) : [blank(), blank()]));
  const [removed, setRemoved] = useState<string[]>([]);
  const [p, set] = useState<any>(() => product ? { ...product, name: product.group_id ? groupName(product) : product.name, category_id: product.category_id ?? '' } : { sku: '', barcode: '', name: '', category_id: '', description: '', base_unit: 'pcs', min_stock: 0, image_path: null, active: true, cost: 0, opening_stock: 0, units: [{ name: 'pcs', factor: 1, price_retail: 0, price_wholesale: 0 }] });
  // nilai stok & modal di formulir selalu per pcs; disimpan dalam satuan dasar
  const sizeNow = String(p.base_unit).trim().toLowerCase() === 'pcs' ? 1 : Number(p.units[0]?.factor || 1);
  const [min, setMin] = useState(() => (product ? toPcs(product.min_stock, pcsSize(product)) : 0));
  const payload = () => ({ ...p,
    min_stock: product && sizeNow === pcsSize(product) && min === toPcs(product.min_stock, sizeNow) ? product.min_stock : fromPcs(min, sizeNow),
    ...(product ? {} : { opening_stock: fromPcs(p.opening_stock, sizeNow), cost: p.cost / sizeNow }) });
  const unit = (i: number, v: object) => set({ ...p, units: p.units.map((u: any, j: number) => (j === i ? { ...u, ...v } : u)) });
  const text = (k: string, label: string) => <Field label={label}><input className="input" value={p[k] ?? ''} onChange={(e) => set({ ...p, [k]: e.target.value })} /></Field>;
  // nonaktifkan varian hanya bila tersisa satu
  const toggle = (on: boolean) => {
    if (!on && variants.length > 1 && product) return toast('Hapus varian lain dulu sampai tersisa satu', 'warn');
    if (on && !product) setVariants((v) => (v.length ? v : [blank(), blank()]));
    setHas(on);
  };
  const save = async () => {
    const grouped = hasVariants || !!product?.group_id;
    if (!grouped) { await write('product', payload()); toast('Produk disimpan'); return onClose(); }
    if (removed.length && !window.confirm(`Hapus ${removed.length} varian? Varian yang sudah punya riwayat akan diarsipkan.`)) return;
    await write('product_group', { group_id: product?.group_id ?? undefined, single: !hasVariants, name: p.name, category_id: p.category_id, description: p.description, image_path: p.image_path, remove: removed,
      variants: variants.map(({ key: _k, stockText: _s, ...v }) => v) });
    toast('Produk disimpan'); onClose();
  };
  return (
    <Modal wide title={product ? 'Ubah Produk' : 'Produk Baru'} onClose={onClose} footer={<><button type="button" className="btn" onClick={onClose}>Batal</button>
      <Action run={save}>Simpan Produk</Action></>}>
      <label className="check"><input type="checkbox" checked={hasVariants} onChange={(e) => toggle(e.target.checked)} /> Produk Memiliki Varian</label>
      <div className="two">{text('name', 'Nama produk')}{!hasVariants && !product?.group_id && <>{text('sku', 'SKU')}{text('barcode', 'Barcode (opsional)')}</>}
        <Field label="Kategori"><select className="input" value={p.category_id} onChange={(e) => set({ ...p, category_id: e.target.value })}><option value="">—</option>{pos.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        {!hasVariants && !product?.group_id && <>
        <Field label="Satuan dasar" hint="gram, ml, meter, atau pcs"><input className="input" value={p.base_unit} disabled={!!product} onChange={(e) => set({ ...p, base_unit: e.target.value })} /></Field>
        <Field label="Stok minimum (pcs)" hint={sizeNow === 1 ? undefined : `1 pcs = ${qty(sizeNow)} ${p.base_unit} (isi satuan jual pertama)`}><input className="input mono" type="number" min="0" step="any" value={min} onChange={(e) => setMin(Number(e.target.value))} /></Field>
        {!product && <><Field label="Harga modal per pcs (Rp)"><input className="input mono" type="number" min="0" step="any" value={p.cost} onChange={(e) => set({ ...p, cost: Number(e.target.value) })} /></Field>
          <Field label="Stok awal (pcs)"><input className="input mono" type="number" step="any" value={p.opening_stock} onChange={(e) => set({ ...p, opening_stock: Number(e.target.value) })} /></Field></>}
        </>}
      </div>
      {product && !hasVariants && !product.group_id && <p className="muted small">Harga modal rata-rata saat ini: {rp(Number(cost ?? 0) * sizeNow)} per pcs. Berubah otomatis lewat pembelian.</p>}
      {text('description', 'Deskripsi')}
      <FilePick label="Foto produk" hint="Dikompres otomatis" name={p.image_path ? 'Foto terpasang' : undefined} onPick={async (f) => {
        try { const path = await (await backend()).upload('products', `${crypto.randomUUID()}.jpg`, await compress(f, 600)); set((v: any) => ({ ...v, image_path: path })); toast('Foto terunggah'); } catch (e: any) { toast(e.message, 'error'); } }} />
      {hasVariants || product?.group_id ? <VariantFields variants={variants} onChange={setVariants} onRemove={(v) => { if (v.id) setRemoved((r) => [...r, v.id!]); setVariants((l) => l.filter((x) => x.key !== v.key)); }} canAdd={hasVariants} /> : <>
      <h3>Satuan jual</h3>
      {p.units.map((u: any, i: number) => <div className="unitrow" key={u.id ?? i}>
        <Field label="Nama satuan"><input className="input" value={u.name} onChange={(e) => unit(i, { name: e.target.value })} /></Field>
        <Field label={`Isi (${p.base_unit})`}><input className="input mono" type="number" min="0" step="any" value={u.factor} onChange={(e) => unit(i, { factor: Number(e.target.value) })} /></Field>
        <Field label="Harga Jual"><Money value={u.price_retail} onChange={(v) => unit(i, { price_retail: v })} /></Field>
        <Field label="Harga grosir"><Money value={u.price_wholesale} onChange={(v) => unit(i, { price_wholesale: v })} /></Field>
        <button type="button" className="btn icon ghost" aria-label="Hapus satuan" disabled={p.units.length === 1} onClick={() => set({ ...p, units: p.units.filter((_: any, j: number) => j !== i) })}><Trash2 size={16} /></button></div>)}
      <button type="button" className="btn" onClick={() => set({ ...p, units: [...p.units, { name: '', factor: 1, price_retail: 0, price_wholesale: 0 }] })}><Plus size={16} /> Satuan</button>
      </>}
      {product && !hasVariants && !product.group_id && <label className="check"><input type="checkbox" checked={p.active} onChange={(e) => set({ ...p, active: e.target.checked })} /> Tampil di Kasir</label>}
    </Modal>
  );
}
