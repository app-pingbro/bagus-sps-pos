// Aturan harga & persetujuan di perangkat — server memeriksa ulang dengan aturan yang sama.
import type { CartLine, Product, Settings, Customer } from './types';
import { rp } from './format';

export const lineTotal = (l: { qty: number; price: number }) => Math.round(l.qty * l.price);
export const unitOf = (products: Product[], unitId: string) => {
  for (const p of products) { const u = p.units.find((x) => x.id === unitId); if (u) return { p, u }; }
  return null;
};
export const priceOf = (u: { price_retail: number; price_wholesale: number }, type: 'eceran' | 'grosir') => (type === 'grosir' ? u.price_wholesale : u.price_retail);
export function totals(lines: CartLine[], discount: number) {
  const subtotal = lines.reduce((s, l) => s + lineTotal(l), 0);
  const disc = Math.min(Math.max(discount || 0, 0), subtotal);
  return { subtotal, discount: disc, total: subtotal - disc };
}
export function approvalReasons(lines: CartLine[], discount: number, paid: number, settings: Settings) {
  const t = totals(lines, discount);
  const out: string[] = [];
  lines.filter((l) => l.manual).forEach((l) => out.push(`Harga manual ${rp(l.price)}`));
  if (t.discount > (t.subtotal * settings.discount_limit_pct) / 100) out.push(`Diskon ${rp(t.discount)} di atas batas ${settings.discount_limit_pct}%`);
  if (paid < t.total && settings.credit_approval !== false) {
    const low = paid < (t.total * settings.min_dp_pct) / 100 ? ` (di bawah DP minimum ${settings.min_dp_pct}%)` : '';
    out.push((paid ? `DP ${rp(paid)} dari ${rp(t.total)}` : `Bayar Nanti ${rp(t.total)} tanpa DP`) + low);
  }
  return out;
}
/** Peringatan stok: total satuan dasar per produk dibanding stok tersimpan. */
export function stockShort(lines: CartLine[], products: Product[]) {
  const need = new Map<string, number>();
  lines.forEach((l) => { const f = unitOf(products, l.unit_id); if (f) need.set(f.p.id, (need.get(f.p.id) ?? 0) + l.qty * f.u.factor); });
  return [...need].map(([id, n]) => ({ p: products.find((x) => x.id === id)!, after: Number(products.find((x) => x.id === id)!.stock) - n })).filter((x) => !x.p.unlimited && x.after < 0);
}
export const defaultPriceType = (c?: Customer | null) => c?.price_type ?? 'eceran';
