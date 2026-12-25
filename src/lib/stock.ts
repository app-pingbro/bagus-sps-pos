import type { Product } from './types';

/** Isi 1 pcs dalam satuan dasar (sama dengan app.pcs_size di database). */
export const pcsSize = (p: Product) => (p.base_unit.toLowerCase() === 'pcs' ? 1 : Number(p.units[0]?.factor || 1));
export const toPcs = (base: number | string, size: number) => Math.round((Number(base) / size) * 100) / 100;
export const fromPcs = (pcs: number, size: number) => Math.round(pcs * size * 1000) / 1000;
export const pcs = (base: number | string, size: number) => `${toPcs(base, size).toLocaleString('id-ID')} pcs`;
