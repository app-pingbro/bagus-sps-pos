// Template, ekspor, baca, dan validasi Excel produk. Pustaka dimuat hanya saat dipakai.
import type { Product } from './types';

export const COLUMNS = ['SKU', 'Barcode', 'Nama Produk', 'Kategori', 'Satuan', 'Harga Modal', 'Harga Jual', 'Harga Grosir', 'Stok', 'Stok Minimum'];
const KEYS = ['sku', 'barcode', 'name', 'category', 'unit', 'cost', 'retail', 'wholesale', 'stock', 'min'] as const;
const NUMERIC = ['cost', 'retail', 'wholesale', 'stock', 'min'];

export type ImportRow = { row: number; sku: string; barcode: string | null; name: string | null; category: string | null; unit: string | null; cost: number | null; retail: number | null; wholesale: number | null; stock: number | null; min: number | null };
export type Checked = { data: ImportRow; errors: string[]; notes: string[]; status: 'Baru' | 'Diperbarui' | 'Dilewati' | 'Gagal' };

async function save(header: string[], rows: any[][], file: string) {
  const { default: write } = await import('write-excel-file/browser');
  const data: any[] = [header.map((c) => ({ value: c, fontWeight: 'bold', backgroundColor: '#FFD600' })),
    ...rows.map((r) => r.map((v) => (v == null || v === '' ? null : typeof v === 'number' ? { value: v, type: Number } : { value: String(v), type: String })))];
  await write(data, { columns: header.map((c) => ({ width: c === 'Nama Produk' || c === 'Keterangan' ? 36 : 16 })) }).toFile(file);
}
export const downloadTemplate = () => save(COLUMNS, [], 'template-produk-bagus-sps.xlsx');
export const exportProducts = (rows: Record<string, any>[], date: string) => save(COLUMNS, rows.map((r) => KEYS.map((k) => r[k])), `produk-stok ${date}.xlsx`);
export const exportFailures = (rows: { row: number; sku: string; message: string }[]) => save(['Baris Excel', 'SKU', 'Keterangan'], rows.map((r) => [r.row, r.sku, r.message]), 'gagal-impor.xlsx');

/** Menerima angka Excel atau teks "105000" / "105.000" / "Rp105.000" / "1,5". */
export function parseNumber(v: unknown): number | null | 'salah' {
  if (v == null || String(v).trim() === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : 'salah';
  const s = String(v).replace(/rp|\s/gi, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
  return /^\d+([.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : 'salah';
}

export async function readProducts(file: File): Promise<{ row: number; data: ImportRow; errors: string[] }[]> {
  const { readSheet } = await import('read-excel-file/browser');
  let sheet: unknown[][];
  try { sheet = await readSheet(file); } catch { throw new Error('Berkas tidak bisa dibaca. Gunakan format .xlsx dari Template Excel.'); }
  const head = (sheet[0] ?? []).map((c) => String(c ?? '').trim().toLowerCase());
  // berkas dari template lama masih memakai "Harga Retail"
  const at = COLUMNS.map((c) => { const i = head.indexOf(c.toLowerCase()); return i < 0 && c === 'Harga Jual' ? head.indexOf('harga retail') : i; });
  const missing = COLUMNS.filter((_, i) => at[i] < 0);
  if (missing.length) throw new Error(`Kolom tidak ditemukan: ${missing.join(', ')}. Gunakan Template Excel.`);
  const out = sheet.slice(1).map((cells, n) => {
    const data: any = { row: n + 2 }, errors: string[] = [];
    KEYS.forEach((k, i) => {
      const v = cells[at[i]];
      if (NUMERIC.includes(k)) {
        const x = parseNumber(v);
        if (x === 'salah') errors.push(`${COLUMNS[i]} harus angka 0 atau lebih`);
        data[k] = x === 'salah' ? null : x !== null && (k === 'retail' || k === 'wholesale') ? Math.round(x) : x;
      } else data[k] = String(v ?? '').trim() || null;
    });
    data.sku ??= '';
    return { row: n + 2, data: data as ImportRow, errors, blank: cells.every((c) => c == null || String(c).trim() === '') };
  }).filter((r) => !r.blank);
  if (!out.length) throw new Error('Berkas belum berisi data.');
  if (out.length > 2000) throw new Error('Maksimal 2.000 baris per berkas.');
  return out;
}

export function checkRows(rows: { data: ImportRow; errors: string[] }[], products: Product[], categories: { name: string }[], costs: Record<string, number>, mode: 'skip' | 'update'): Checked[] {
  const low = (s: string) => s.toLowerCase();
  const bySku = new Map(products.map((p) => [low(p.sku), p]));
  const byBarcode = new Map(products.filter((p) => p.barcode).map((p) => [low(p.barcode!), p]));
  const known = new Set(categories.map((c) => low(c.name)));
  const skus = new Map<string, number>(), barcodes = new Map<string, number>();
  return rows.map(({ data: d, errors: before }) => {
    const errors = [...before], notes: string[] = [];
    const old = bySku.get(low(d.sku));
    if (!d.sku) errors.push('SKU wajib diisi');
    else if (skus.has(low(d.sku))) errors.push(`SKU sama dengan baris ${skus.get(low(d.sku))}`);
    else skus.set(low(d.sku), d.row);
    if (d.barcode) {
      const owner = byBarcode.get(low(d.barcode));
      if (barcodes.has(low(d.barcode))) errors.push(`Barcode sama dengan baris ${barcodes.get(low(d.barcode))}`);
      else barcodes.set(low(d.barcode), d.row);
      if (owner && owner.id !== old?.id) errors.push(`Barcode sudah dipakai ${owner.name}`);
    }
    if (!old) {
      if (!d.name) errors.push('Nama Produk wajib diisi');
      if (!d.unit) errors.push('Satuan wajib diisi');
      if (d.retail === null && !before.length) errors.push('Harga Jual wajib diisi');
    } else if (old.archived && mode === 'update') {
      errors.push('SKU ada di arsip. Pulihkan produknya dulu');
    } else if (mode === 'update' && d.cost !== null) {
      const size = old.base_unit.toLowerCase() === 'pcs' ? 1 : Number(old.units[0]?.factor || 1);
      if (Math.abs(d.cost - Number(costs[old.id] ?? 0) * size) > 0.5) notes.push('Harga Modal tidak diubah (dihitung dari pembelian)');
    }
    if (d.category && !known.has(low(d.category))) notes.push(`Kategori baru: ${d.category}`);
    const status = old && mode === 'skip' && d.sku ? 'Dilewati' : errors.length ? 'Gagal' : old ? 'Diperbarui' : 'Baru';
    return { data: d, errors, notes, status };
  });
}
