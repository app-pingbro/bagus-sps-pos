import { Plus, Trash2, Infinity as InfinityIcon } from 'lucide-react';
import { rp } from '../../lib/format';
import { pcs, pcsSize, toPcs } from '../../lib/stock';
import type { Product } from '../../lib/types';
import { Checked, NumberInput } from './fields';

export type Variant = {
  key: string; id?: string; variant: string; sku: string; barcode: string; price_retail: number | null; cost: number | null; stock: number | null; unlimited: boolean;
  /** hanya untuk varian tersimpan: tidak ditampilkan, tetapi dijaga agar tidak hilang */
  old?: { retail: number; wholesale: number; stockText: string };
};
export const blank = (): Variant => ({ key: crypto.randomUUID(), variant: '', sku: '', barcode: '', price_retail: null, cost: null, stock: null, unlimited: false });
export const fromProduct = (p: Product, costs: Record<string, number>): Variant => ({
  key: p.id, id: p.id, variant: p.variant_name ?? '', sku: p.sku, barcode: p.barcode ?? '', unlimited: !!p.unlimited,
  price_retail: p.units[0]?.price_retail ?? null, cost: Number(costs[p.id] ?? 0) * pcsSize(p), stock: toPcs(p.stock, pcsSize(p)),
  old: { retail: p.units[0]?.price_retail ?? 0, wholesale: p.units[0]?.price_wholesale ?? 0, stockText: pcs(p.stock, pcsSize(p)) },
});

type Props = { variants: Variant[]; errors: Record<string, string>; canAdd: boolean; onChange: (v: Variant[]) => void; onRemove: (v: Variant) => void };

export function VariantFields({ variants, errors, canAdd, onChange, onRemove }: Props) {
  const patch = (key: string, v: Partial<Variant>) => onChange(variants.map((x) => (x.key === key ? { ...x, ...v } : x)));
  return (
    <>
      <h3>Varian</h3>
      {variants.some((v) => v.id) && <p className="muted small">Modal dan stok varian yang sudah tersimpan diubah lewat Pembelian dan Atur Stok.</p>}
      {variants.map((v, i) => (
        <fieldset className="variant" key={v.key}>
          <legend>Varian {i + 1}</legend>
          <div className="variant-grid">
            <Checked label="Nama Varian" required error={errors[`${v.key}.variant`]}><input className="input" placeholder="Putih 1 Kg" autoComplete="off" value={v.variant} onChange={(e) => patch(v.key, { variant: e.target.value })} /></Checked>
            <Checked label="Modal (Rp)" required={!v.id} error={errors[`${v.key}.cost`]}>
              {v.id ? <input className="input mono" value={rp(v.cost)} disabled /> : <NumberInput money value={v.cost} onChange={(n) => patch(v.key, { cost: n })} />}</Checked>
            <Checked label="Harga Jual (Rp)" required error={errors[`${v.key}.price`]}><NumberInput money value={v.price_retail} onChange={(n) => patch(v.key, { price_retail: n })} /></Checked>
            <Checked label="Stok (PCS)" required={!v.id && !v.unlimited} error={errors[`${v.key}.stock`]}>
              {v.unlimited ? <input className="input" value="Tak terbatas" disabled /> : v.id ? <input className="input mono" value={v.old!.stockText} disabled />
                : <NumberInput value={v.stock} onChange={(n) => patch(v.key, { stock: n })} />}</Checked>
          </div>
          <div className="variant-foot">
            <button type="button" className={`btn unlimited ${v.unlimited ? 'on' : ''}`} aria-pressed={v.unlimited} onClick={() => patch(v.key, { unlimited: !v.unlimited })}><InfinityIcon size={16} /> Stok Unlimited: {v.unlimited ? 'Aktif' : 'Nonaktif'}</button>
            <button type="button" className="btn ghost red" aria-label={`Hapus varian ${i + 1}`} disabled={variants.length === 1} onClick={() => onRemove(v)}><Trash2 size={16} /> Hapus</button>
          </div>
        </fieldset>))}
      {canAdd && <button type="button" className="btn" onClick={() => onChange([...variants, blank()])}><Plus size={16} /> Varian</button>}
    </>
  );
}
