import { Plus, Trash2 } from 'lucide-react';
import { Field, Money } from '../../components/ui';
import { rp } from '../../lib/format';
import { pcs, pcsSize, toPcs } from '../../lib/stock';
import type { Product } from '../../lib/types';

export type Variant = { key: string; id?: string; variant: string; sku: string; barcode: string; price_retail: number; price_wholesale: number; min: number; cost: number; stock: number; stockText?: string };
export const blank = (): Variant => ({ key: crypto.randomUUID(), variant: '', sku: '', barcode: '', price_retail: 0, price_wholesale: 0, min: 0, cost: 0, stock: 0 });
export const fromProduct = (p: Product, costs: Record<string, number>): Variant => ({
  key: p.id, id: p.id, variant: p.variant_name ?? '', sku: p.sku, barcode: p.barcode ?? '',
  price_retail: p.units[0]?.price_retail ?? 0, price_wholesale: p.units[0]?.price_wholesale ?? 0,
  min: toPcs(p.min_stock, pcsSize(p)), cost: Number(costs[p.id] ?? 0) * pcsSize(p), stock: toPcs(p.stock, pcsSize(p)), stockText: pcs(p.stock, pcsSize(p)),
});

type Props = { variants: Variant[]; canAdd: boolean; onChange: (v: Variant[]) => void; onRemove: (v: Variant) => void };

export function VariantFields({ variants, canAdd, onChange, onRemove }: Props) {
  const patch = (key: string, v: Partial<Variant>) => onChange(variants.map((x) => (x.key === key ? { ...x, ...v } : x)));
  const num = (v: Variant, k: 'min' | 'cost' | 'stock', label: string) =>
    <Field label={label}><input className="input mono" type="number" min="0" step="any" value={v[k]} onChange={(e) => patch(v.key, { [k]: Number(e.target.value) })} /></Field>;
  return (
    <>
      <h3>Varian</h3>
      <p className="muted small">Stok dan harga modal varian yang sudah tersimpan diubah lewat Atur Stok dan Pembelian. Harga Grosir kosong berarti sama dengan Harga Jual.</p>
      {variants.map((v, i) => (
        <fieldset className="variant" key={v.key}>
          <legend>Varian {i + 1}</legend>
          <button type="button" className="btn icon ghost variant-del" aria-label={`Hapus varian ${i + 1}`} disabled={variants.length === 1} onClick={() => onRemove(v)}><Trash2 size={16} /></button>
          <div className="variant-grid">
            <Field label="Nama varian"><input className="input" placeholder="Putih 1 Kg" value={v.variant} onChange={(e) => patch(v.key, { variant: e.target.value })} /></Field>
            <Field label="SKU"><input className="input mono" value={v.sku} onChange={(e) => patch(v.key, { sku: e.target.value })} /></Field>
            <Field label="Barcode (opsional)"><input className="input mono" value={v.barcode} onChange={(e) => patch(v.key, { barcode: e.target.value })} /></Field>
            {v.id ? <><Field label="Stok"><input className="input mono" value={v.stockText} disabled /></Field>
              <Field label="Harga modal / pcs"><input className="input mono" value={rp(v.cost)} disabled /></Field></>
              : <>{num(v, 'stock', 'Stok awal (pcs)')}{num(v, 'cost', 'Harga modal / pcs')}</>}
            <Field label="Harga Jual"><Money value={v.price_retail} onChange={(n) => patch(v.key, { price_retail: n })} /></Field>
            <Field label="Harga Grosir"><Money value={v.price_wholesale} onChange={(n) => patch(v.key, { price_wholesale: n })} /></Field>
            {num(v, 'min', 'Stok minimum (pcs)')}
          </div>
        </fieldset>))}
      {canAdd && <button type="button" className="btn" onClick={() => onChange([...variants, blank()])}><Plus size={16} /> Varian</button>}
    </>
  );
}
