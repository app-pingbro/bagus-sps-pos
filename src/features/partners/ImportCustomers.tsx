import { useMemo, useState } from 'react';
import { Upload, Download, FileSpreadsheet } from 'lucide-react';
import { invalidate } from '../../lib/store';
import { tools } from '../../lib/tools';
import { checkCustomers, downloadFailures, downloadTemplate, readCustomers, type CustomerRow } from '../../lib/customerExcel';
import { Action, Badge, Modal, Table, toast } from '../../components/ui';

type Result = { created: number; updated: number; skipped: number; failed: { row: number; name: string; message: string }[] };
const TONE = { Baru: 'green', Diperbarui: 'cyan', Dilewati: undefined, Gagal: 'red' } as const;
const CHUNK = 200;

export function ImportCustomers({ existing, onClose }: { existing: { name: string; phone: string; archived?: boolean }[]; onClose: () => void }) {
  const [file, setFile] = useState<{ name: string; rows: CustomerRow[] } | null>(null);
  const [mode, setMode] = useState<'skip' | 'update'>('skip');
  const [result, setResult] = useState<Result | null>(null);
  const rows = useMemo(() => (file && !result ? checkCustomers(file.rows, existing, mode) : []), [file, existing, mode, result]);
  const ready = rows.filter((r) => r.status === 'Baru' || r.status === 'Diperbarui');
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  const pick = async (f: File) => {
    try { setResult(null); setFile({ name: f.name, rows: await readCustomers(f) }); }
    catch (e: any) { setFile(null); toast(e.message, 'error'); }
  };
  const run = async () => {
    const total: Result = { created: 0, updated: 0, skipped: count('Dilewati'), failed: rows.filter((r) => r.status === 'Gagal').map((r) => ({ row: r.data.row, name: r.data.name, message: r.info })) };
    for (let i = 0; i < ready.length; i += CHUNK) {
      try {
        const res: Result = await tools('customer_import', { rows: ready.slice(i, i + CHUNK).map((r) => r.data), mode });
        total.created += res.created; total.updated += res.updated; total.skipped += res.skipped; total.failed.push(...res.failed);
      } catch (e: any) {
        total.failed.push(...ready.slice(i).map((r) => ({ row: r.data.row, name: r.data.name, message: `Belum dipastikan tersimpan: ${e.message}` })));
        break;
      }
    }
    total.failed.sort((a, b) => a.row - b.row);
    invalidate(); setResult(total);
  };
  return (
    <Modal wide title="Import Customer" sub={file?.name} icon={<FileSpreadsheet size={20} />} onClose={onClose}
      footer={result ? <button type="button" className="btn primary" onClick={onClose}>Selesai</button>
        : <><button type="button" className="btn" onClick={onClose}>Batal</button><Action disabled={!ready.length} run={run}>Impor {ready.length} Customer</Action></>}>
      {result ? <>
        <div className={`alert ${result.failed.length ? 'amber' : 'green'}`} role="status">{result.created + result.updated} berhasil ({result.created} baru, {result.updated} diperbarui), {result.skipped} dilewati, {result.failed.length} gagal.</div>
        {!!result.failed.length && <>
          <button type="button" className="btn" onClick={() => downloadFailures(result.failed)}><Download size={16} /> Unduh Laporan Gagal</button>
          <Table head={['Baris', 'Nama', 'Keterangan']} rows={result.failed.map((f) => ({ key: `${f.row}`, cells: [f.row, f.name || '—', f.message] }))} />
        </>}
      </> : <>
        <p className="muted small">Kolom: Nama Customer, Nomor WhatsApp, Alamat, Catatan. Nama dan nomor wajib diisi. Import hanya menambah atau memperbarui, tidak menghapus data.</p>
        <div className="row wrap">
          <button type="button" className="btn" onClick={() => downloadTemplate()}><Download size={16} /> Template Excel</button>
          <label className="btn primary"><Upload size={16} /> Pilih Berkas Excel<input type="file" accept=".xlsx,.xls" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = ''; }} /></label>
        </div>
        {file && <>
          <fieldset className="import-opts"><legend>Nomor WhatsApp yang sudah ada</legend>
            <label className="check"><input type="radio" name="dup" checked={mode === 'skip'} onChange={() => setMode('skip')} /> Lewati</label>
            <label className="check"><input type="radio" name="dup" checked={mode === 'update'} onChange={() => setMode('update')} /> Perbarui data (sel kosong tidak menghapus)</label>
          </fieldset>
          <p role="status"><b>Pratinjau {rows.length} baris:</b> {count('Baru')} baru · {count('Diperbarui')} diperbarui · {count('Dilewati')} dilewati · <span className={count('Gagal') ? 'red' : ''}>{count('Gagal')} gagal</span></p>
          <Table head={['Baris', 'Nama Customer', 'WhatsApp', 'Alamat', 'Catatan', 'Status', 'Keterangan']}
            rows={[...rows].sort((a, b) => Number(b.status === 'Gagal') - Number(a.status === 'Gagal')).map((r) => ({ key: `${r.data.row}`, cells: [r.data.row, r.data.name || '—', <span className="mono small">{r.data.phone || '—'}</span>,
              r.data.address || '—', r.data.note || '—', <Badge value={r.status} tone={TONE[r.status]} />, r.info || '—'] }))} />
        </>}
      </>}
    </Modal>
  );
}
