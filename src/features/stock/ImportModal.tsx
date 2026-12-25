import { useMemo, useState } from 'react';
import { Upload, Download, FileSpreadsheet } from 'lucide-react';
import { usePos } from '../../App';
import { write } from '../../lib/store';
import { rp } from '../../lib/format';
import { checkRows, downloadTemplate, exportFailures, readProducts, type ImportRow } from '../../lib/productExcel';
import { Action, Badge, Modal, Table, toast } from '../../components/ui';

type Result = { created: number; updated: number; skipped: number; failed: { row: number; sku: string; message: string }[] };
const TONE = { Baru: 'green', Diperbarui: 'cyan', Dilewati: undefined, Gagal: 'red' } as const;
const CHUNK = 200;

export function ImportModal({ costs, onClose }: { costs: Record<string, number>; onClose: () => void }) {
  const { pos } = usePos();
  const [file, setFile] = useState<{ name: string; rows: { data: ImportRow; errors: string[] }[] } | null>(null);
  const [mode, setMode] = useState<'skip' | 'update'>('skip');
  const [syncStock, setSync] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  // pemeriksaan dibekukan setelah disimpan agar pratinjau tidak berubah oleh data baru
  const rows = useMemo(() => (file && !result ? checkRows(file.rows, pos.products, pos.categories, costs, mode) : []), [file, pos, costs, mode, result]);
  const ready = rows.filter((r) => r.status === 'Baru' || r.status === 'Diperbarui');
  const count = (s: string) => rows.filter((r) => r.status === s).length;

  const pick = async (f: File) => {
    try { setResult(null); setFile({ name: f.name, rows: await readProducts(f) }); }
    catch (e: any) { setFile(null); toast(e.message, 'error'); }
  };
  const run = async () => {
    const total: Result = { created: 0, updated: 0, skipped: count('Dilewati'), failed: rows.filter((r) => r.status === 'Gagal').map((r) => ({ row: r.data.row, sku: r.data.sku, message: r.errors.join('; ') })) };
    for (let i = 0; i < ready.length; i += CHUNK) {
      const part = ready.slice(i, i + CHUNK).map((r) => r.data);
      try {
        const res: Result = await write('product_import', { rows: part, mode, sync_stock: syncStock });
        total.created += res.created; total.updated += res.updated; total.skipped += res.skipped; total.failed.push(...res.failed);
      } catch (e: any) {
        total.failed.push(...ready.slice(i).map((r) => ({ row: r.data.row, sku: r.data.sku, message: `Belum dipastikan tersimpan: ${e.message}` })));
        break;
      }
    }
    total.failed.sort((a, b) => a.row - b.row);
    setResult(total);
  };

  return (
    <Modal wide title="Import Excel" sub={file?.name} icon={<FileSpreadsheet size={20} />} onClose={onClose}
      footer={result ? <button type="button" className="btn primary" onClick={onClose}>Selesai</button>
        : <><button type="button" className="btn" onClick={onClose}>Batal</button><Action disabled={!ready.length} run={run}>Simpan {ready.length} Produk</Action></>}>
      {result ? <>
        <div className={`alert ${result.failed.length ? 'amber' : 'green'}`} role="status">{result.created} produk baru, {result.updated} diperbarui, {result.skipped} dilewati, {result.failed.length} gagal.</div>
        {!!result.failed.length && <>
          <button type="button" className="btn" onClick={() => exportFailures(result.failed)}><Download size={16} /> Unduh Laporan Gagal</button>
          <Table head={['Baris', 'SKU', 'Keterangan']} rows={result.failed.map((f) => ({ key: `${f.row}`, cells: [f.row, f.sku || '—', f.message] }))} />
        </>}
      </> : <>
        <p className="muted small">Gunakan Template Excel. Stok dan Stok Minimum diisi dalam pcs, Harga Modal per pcs, angka tanpa rumus. Sel kosong pada produk lama berarti tidak diubah.</p>
        <div className="row">
          <button type="button" className="btn" onClick={() => downloadTemplate()}><Download size={16} /> Template Excel</button>
          <label className="btn primary"><Upload size={16} /> Pilih Berkas Excel<input type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = ''; }} /></label>
        </div>
        {file && <>
          <fieldset className="import-opts"><legend>SKU yang sudah ada</legend>
            <label className="check"><input type="radio" name="mode" checked={mode === 'skip'} onChange={() => setMode('skip')} /> Lewati</label>
            <label className="check"><input type="radio" name="mode" checked={mode === 'update'} onChange={() => setMode('update')} /> Perbarui data dan harga</label>
            {mode === 'update' && <label className="check"><input type="checkbox" checked={syncStock} onChange={(e) => setSync(e.target.checked)} /> Samakan juga stok dengan isi berkas (tercatat sebagai penyesuaian)</label>}
          </fieldset>
          <p role="status"><b>Pratinjau {rows.length} baris:</b> {count('Baru')} baru · {count('Diperbarui')} diperbarui · {count('Dilewati')} dilewati · <span className={count('Gagal') ? 'red' : ''}>{count('Gagal')} gagal</span></p>
          <Table head={['Baris', 'SKU', 'Nama Produk', 'Harga Retail', 'Stok', 'Status', 'Keterangan']}
            rows={[...rows].sort((a, b) => Number(b.status === 'Gagal') - Number(a.status === 'Gagal')).map((r) => ({ key: `${r.data.row}`, cells: [r.data.row, <span className="mono small">{r.data.sku || '—'}</span>, r.data.name ?? '—',
              <span className="mono">{r.data.retail === null ? '—' : rp(r.data.retail)}</span>, <span className="mono">{r.data.stock === null ? '—' : `${r.data.stock.toLocaleString('id-ID')} pcs`}</span>,
              <Badge value={r.status} tone={TONE[r.status]} />, [...(r.status === 'Gagal' ? r.errors : []), ...r.notes].join('; ') || '—'] }))} />
        </>}
      </>}
    </Modal>
  );
}
