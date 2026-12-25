import type { Product } from './types';

/** Isi 1 pcs dalam satuan dasar (sama dengan app.pcs_size di database). */
export const pcsSize = (p: Product) => (p.base_unit.toLowerCase() === 'pcs' ? 1 : Number(p.units[0]?.factor || 1));
export const toPcs = (base: number | string, size: number) => Math.round((Number(base) / size) * 100) / 100;
export const fromPcs = (pcs: number, size: number) => Math.round(pcs * size * 1000) / 1000;
export const pcs = (base: number | string, size: number) => `${toPcs(base, size).toLocaleString('id-ID')} pcs`;
/** Nama induk produk bervarian ("Tinta Rubber - Putih 1 Kg" → "Tinta Rubber"). */
export const groupName = (p: Product) => (p.variant_name && p.name.endsWith(` - ${p.variant_name}`) ? p.name.slice(0, -(p.variant_name.length + 3)) : p.name);
