import { Plus, Trash2, ArrowUp, ArrowDown, Infinity as InfinityIcon } from 'lucide-react';
import { fromPcs, pcsSize, toPcs } from '../../lib/stock';
import type { Product } from '../../lib/types';
import { Checked, NumberInput } from './fields';

export type Variant = {
  key: string; id?: string; variant: string; sku: string; barcode: string; price_retail: number | null; cost: number | null; stock: number | null; unlimited: boolean;
  /** hanya untuk varian tersimpan: tidak ditampilkan, tetapi dijaga agar tidak hilang */
  old?: { retail: number; wholesale: number; cost: number;
    /** stok terbaru dari server (pcs & satuan dasar); kosong = belum termuat */
    stock?: number; raw?: number };
};
export const blank = (): Variant => ({ key: crypto.randomUUID(), variant: '', sku: '', barcode: '', price_retail: null, cost: null, stock: null, unlimited: false });
export const fromProduct = (p: Product, costs: Record<string, number>): Variant => {
  const cost = Number(costs[p.id] ?? 0) * pcsSize(p);
  return {
  key: p.id, id: p.id, variant: p.variant_name ?? '', sku: p.sku, barcode: p.barcode ?? '', unlimited: !!p.unlimited,
  price_retail: p.units[0]?.price_retail ?? null, cost, stock: null,
  old: { retail: p.units[0]?.price_retail ?? 0, wholesale: p.units[0]?.price_wholesale ?? 0, cost },
  };
};

/** Isi stok dengan angka terbaru; ketikan pengguna tidak ada karena kolom terkunci sampai termuat. */
export const withStock = (v: Variant, p?: Product): Variant => {
  if (!p || !v.old) return v;
  const stock = toPcs(p.stock, pcsSize(p));
  return { ...v, stock, old: { ...v.old, stock, raw: Number(p.stock) } };
};
/** Nilai yang dikirim hanya bila stok produk tersimpan benar-benar diubah. */
export const stockChange = (v: Variant | undefined, p: Product | undefined, unlimited: boolean) =>
  v?.old?.raw === undefined || !p || unlimited || v.stock === null || v.stock === v.old.stock ? {} : { stock_set: fromPcs(v.stock, pcsSize(p)), stock_seen: v.old.raw };

type Props = { variants: Variant[]; errors: Record<string, string>; canAdd: boolean; onChange: (v: Variant[]) => void; onRemove: (v: Variant) => void };

export function VariantFields({ variants, errors, canAdd, onChange, onRemove }: Props) {
  const patch = (key: string, v: Partial<Variant>) => onChange(variants.map((x) => (x.key === key ? { ...x, ...v } : x)));
  // urutan di formulir = urutan di Manajemen Stok dan Kasir
  const move = (i: number, step: -1 | 1) => { const next = [...variants]; [next[i], next[i + step]] = [next[i + step], next[i]]; onChange(next); };
  return (
    <>
      <h3>Varian</h3>
      {variants.some((v) => v.id) && <p className="muted small">Perubahan stok varian tersimpan dicatat sebagai penyesuaian stok. Modal juga dihitung ulang otomatis saat ada Pembelian.</p>}
      {variants.map((v, i) => (
        <fieldset className="variant" key={v.key} data-variant={v.id}>
          <legend>Varian {i + 1}</legend>
          <div className="variant-grid">
            <Checked label="Nama Varian" required error={errors[`${v.key}.variant`]}><input className="input" placeholder="Putih 1 Kg" autoComplete="off" value={v.variant} onChange={(e) => patch(v.key, { variant: e.target.value })} /></Checked>
            <Checked label="Modal (Rp)" required error={errors[`${v.key}.cost`]}><NumberInput money value={v.cost} onChange={(n) => patch(v.key, { cost: n })} /></Checked>
            <Checked label="Harga Jual (Rp)" required error={errors[`${v.key}.price`]}><NumberInput money value={v.price_retail} onChange={(n) => patch(v.key, { price_retail: n })} /></Checked>
            <Checked label="Stok (PCS)" required={!v.unlimited} error={errors[`${v.key}.stock`]}>
              {v.unlimited ? <input className="input" value="Tak terbatas" disabled /> : v.id && v.old!.raw === undefined ? <input className="input" value="Memuat…" disabled />
                : <NumberInput value={v.stock} onChange={(n) => patch(v.key, { stock: n })} />}</Checked>
          </div>
          <div className="variant-foot">
            <button type="button" className={`btn unlimited ${v.unlimited ? 'on' : ''}`} aria-pressed={v.unlimited} onClick={() => patch(v.key, { unlimited: !v.unlimited })}><InfinityIcon size={16} /> Stok Unlimited: {v.unlimited ? 'Aktif' : 'Nonaktif'}</button>
            {variants.length > 1 && <span className="variant-move">
              <button type="button" className="btn" aria-label={`Naikkan varian ${i + 1}`} title="Naikkan urutan" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
              <button type="button" className="btn" aria-label={`Turunkan varian ${i + 1}`} title="Turunkan urutan" disabled={i === variants.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
            </span>}
            <button type="button" className="btn ghost red" aria-label={`Hapus varian ${i + 1}`} disabled={variants.length === 1} onClick={() => onRemove(v)}><Trash2 size={16} /> Hapus</button>
          </div>
        </fieldset>))}
      {canAdd && <button type="button" className="btn" onClick={() => onChange([...variants, blank()])}><Plus size={16} /> Varian</button>}
    </>
  );
}
