// Template, baca, dan validasi Excel pelanggan.
export const COLUMNS = ['Nama Customer', 'Nomor WhatsApp', 'Alamat', 'Catatan'];
const KEYS = ['name', 'phone', 'address', 'note'] as const;
export type CustomerRow = { row: number; name: string; phone: string; address: string; note: string };
export type CheckedCustomer = { data: CustomerRow; status: 'Baru' | 'Diperbarui' | 'Dilewati' | 'Gagal'; info: string };

async function save(header: string[], rows: (string | number)[][], file: string) {
  const { default: write } = await import('write-excel-file/browser');
  const data: any[] = [header.map((c) => ({ value: c, fontWeight: 'bold', backgroundColor: '#FFD600' })),
    ...rows.map((r) => r.map((v) => (v === '' ? null : { value: String(v), type: String })))];
  await write(data, { columns: header.map(() => ({ width: 28 })) }).toFile(file);
}
export const downloadTemplate = () => save(COLUMNS, [], 'template-customer-bagus-sps.xlsx');
export const downloadFailures = (rows: { row: number; name: string; message: string }[]) => save(['Baris Excel', 'Nama Customer', 'Keterangan'], rows.map((r) => [r.row, r.name, r.message]), 'gagal-impor-customer.xlsx');

/** Sama dengan app.wa_phone di database: 62812… atau null bila bukan nomor seluler Indonesia. */
export function waPhone(v: unknown): string | null {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1); else if (d.startsWith('8')) d = '62' + d;
  return /^628\d{7,11}$/.test(d) ? d : null;
}

function readXls(buf: ArrayBuffer): Promise<unknown[][]> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./xls.worker.ts', import.meta.url), { type: 'module' });
    const done = (rows?: unknown[][]) => { clearTimeout(timer); w.terminate(); if (rows) resolve(rows); else reject(new Error('gagal')); };
    const timer = setTimeout(done, 15000);
    w.onmessage = (e) => done(e.data.rows);
    w.onerror = () => done();
    w.postMessage(buf, [buf]);
  });
}

export async function readCustomers(file: File): Promise<CustomerRow[]> {
  if (file.size > 5 * 1024 * 1024) throw new Error('Berkas terlalu besar (maksimal 5 MB).');
  let sheet: unknown[][];
  try {
    // isi berkas yang menentukan formatnya, bukan hanya nama: D0 CF = Excel lama
    const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    if (head[0] === 0xd0 && head[1] === 0xcf) sheet = await readXls(await file.arrayBuffer());
    else { const { readSheet } = await import('read-excel-file/browser'); sheet = await readSheet(file); }
  } catch { throw new Error('Berkas tidak bisa dibaca. Gunakan .xlsx atau .xls dari Template Excel.'); }
  const header = (sheet[0] ?? []).map((c) => String(c ?? '').trim().toLowerCase());
  const at = COLUMNS.map((c) => header.indexOf(c.toLowerCase()));
  const missing = COLUMNS.filter((_, i) => at[i] < 0);
  if (missing.length) throw new Error(`Kolom tidak ditemukan: ${missing.join(', ')}. Gunakan Template Excel.`);
  const out = sheet.slice(1).map((cells, n) => ({ row: n + 2, ...Object.fromEntries(KEYS.map((k, i) => [k, String(cells[at[i]] ?? '').trim()])) }) as CustomerRow)
    .filter((r) => KEYS.some((k) => r[k]));
  if (!out.length) throw new Error('Berkas belum berisi data.');
  if (out.length > 2000) throw new Error('Maksimal 2.000 baris per berkas.');
  return out;
}

export function checkCustomers(rows: CustomerRow[], existing: { name: string; phone: string; archived?: boolean }[], mode: 'skip' | 'update'): CheckedCustomer[] {
  const known = new Map<string, { name: string; archived?: boolean }>();
  // pelanggan aktif didahulukan bila satu nomor dipakai lebih dari satu data
  [...existing].sort((a, b) => Number(!!a.archived) - Number(!!b.archived)).forEach((c) => { const p = waPhone(c.phone); if (p && !known.has(p)) known.set(p, c); });
  const seen = new Map<string, number>();
  return rows.map((data) => {
    const phone = waPhone(data.phone);
    const errors = [!data.name && 'Nama Customer kosong', !data.phone ? 'Nomor WhatsApp kosong' : !phone && 'Nomor WhatsApp tidak valid'].filter(Boolean);
    if (errors.length) return { data, status: 'Gagal', info: errors.join('; ') };
    if (seen.has(phone!)) return { data, status: 'Dilewati', info: `Nomor sama dengan baris ${seen.get(phone!)}` };
    seen.set(phone!, data.row);
    const old = known.get(phone!);
    if (!old) return { data, status: 'Baru', info: '' };
    return { data, status: mode === 'skip' ? 'Dilewati' : 'Diperbarui', info: `Nomor sudah dipakai ${old.name}${old.archived ? ' (arsip)' : ''}` };
  });
}
