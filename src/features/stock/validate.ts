import type { Product } from '../../lib/types';
import type { Variant } from './VariantFields';

export type Problem = { key: string; where: string; message: string };
const EMPTY = 'Wajib diisi';

/** Urutan hasil = urutan kolom di layar. Kolom opsional dan stok unlimited tidak diperiksa. */
export function validate(p: any, o: { isNew: boolean; grouped: boolean; variants: Variant[]; products: Product[]; ownId?: string }): Problem[] {
  const out: Problem[] = [];
  const need = (key: string, where: string, bad: unknown, message = EMPTY) => { if (bad) out.push({ key, where, message }); };
  const blank = (s: unknown) => !String(s ?? '').trim();
  const taken = (sku: string) => o.products.some((x) => x.id !== o.ownId && x.sku.toLowerCase() === sku.trim().toLowerCase());
  need('name', 'Nama produk', blank(p.name));
  if (!o.grouped) {
    need('sku', 'SKU', blank(p.sku) || taken(p.sku), blank(p.sku) ? EMPTY : 'SKU sudah dipakai produk lain');
    need('base_unit', 'Satuan dasar', blank(p.base_unit));
    if (o.isNew) {
      need('cost', 'Harga modal per PCS', p.cost === null);
      if (!p.unlimited) need('opening_stock', 'Stok awal', p.opening_stock === null);
    }
    const own = o.variants[0];
    if (!o.isNew && !p.unlimited && own?.old?.raw !== undefined) need('stock', 'Stok', own.stock === null);
    p.units.forEach((u: any, i: number) => {
      const at = p.units.length > 1 ? ` per ${u.name}` : '';
      need(`u${i}.price`, `Harga Jual${at}`, !u.price_retail, u.price_retail === 0 ? 'Harus lebih dari 0' : EMPTY);
    });
  } else {
    const seen = new Set<string>();
    o.variants.forEach((v, i) => {
      const at = `Varian ${i + 1} — `, name = v.variant.trim().toLowerCase();
      need(`${v.key}.variant`, `${at}Nama Varian`, !name || seen.has(name), name ? 'Nama varian dipakai dua kali' : EMPTY);
      seen.add(name);
      need(`${v.key}.cost`, `${at}Modal`, v.cost === null);
      need(`${v.key}.price`, `${at}Harga Jual`, !v.price_retail, v.price_retail === 0 ? 'Harus lebih dari 0' : EMPTY);
      if (!v.unlimited && (!v.id || v.old?.raw !== undefined)) need(`${v.key}.stock`, `${at}Stok`, v.stock === null);
    });
  }
  return out;
}

const slug = (s: string) => s.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8);
/** SKU varian baru dibuat otomatis, mis. TINTARUB-PUTIH1KG. */
export function autoSku(product: string, variant: string, used: Set<string>) {
  const base = `${slug(product) || 'PRD'}-${slug(variant) || 'V'}`;
  let sku = base;
  for (let n = 2; used.has(sku.toLowerCase()); n++) sku = `${base}-${n}`;
  used.add(sku.toLowerCase());
  return sku;
}
