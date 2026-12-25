import { useState } from 'react';
import { usePos } from '../../App';
import { write } from '../../lib/store';
import { Action, Badge, toast } from '../../components/ui';
import { printReceipt } from '../../components/Receipt';
import { METHODS, choose, connect, disconnect, forget, supported, usePrinter, type Method } from '../../lib/printer';
import { sample, templateOf } from '../../lib/receipt';

export function PrinterSettings() {
  const { pos } = usePos();
  const owner = pos.me.role === 'owner';
  const printer = usePrinter();
  const [method, setMethod] = useState<Method>(printer.saved?.method ?? (['ble', 'serial', 'rawbt'] as Method[]).find(supported) ?? 'system');
  const t = templateOf(pos.settings);
  const save = async (patch: { paper_mm?: 58 | 80; auto_print?: boolean }) => {
    const s = pos.settings;
    await write('receipt_settings', { ...s, logo: s.logo ?? null, paper_mm: patch.paper_mm ?? s.paper_mm, receipt: { ...t, auto_print: patch.auto_print ?? t.auto_print } });
    toast('Pengaturan printer disimpan');
  };
  return (
    <div className="stack narrow">
      <div className="card pad"><h2>Printer di perangkat ini</h2>
        <p className="printer-status" role="status"><Badge tone={printer.connected ? 'green' : 'gray'} value={printer.busy ? 'Memproses…' : printer.connected ? 'Terhubung' : 'Belum terhubung'} /> <span>{printer.saved?.name ?? 'Belum ada printer dipilih'}</span></p>
        <label className="field"><span>Metode koneksi</span><select className="input" value={method} onChange={(e) => setMethod(e.target.value as Method)}>
          {(Object.keys(METHODS) as Method[]).map((m) => <option key={m} value={m} disabled={!supported(m)}>{METHODS[m].label}{supported(m) ? '' : ' — tidak didukung di sini'}</option>)}</select></label>
        <p className="muted small">{METHODS[method].hint}</p>
        <div className="printer-buttons">
          <Action run={() => choose(method).then(() => toast('Printer dipilih'))}>Pilih Printer</Action>
          <Action className="btn" disabled={!printer.saved || printer.connected} run={() => connect().then(() => toast('Printer terhubung'))}>Hubungkan Printer</Action>
          <Action className="btn" run={() => printReceipt(sample(pos.me.name), pos.settings)}>Test Print</Action>
          <Action className="btn" disabled={!printer.connected} run={disconnect}>Putuskan Koneksi</Action>
          {printer.saved && <button type="button" className="link" onClick={forget}>Lupakan printer</button>}
        </div>
        <p className="muted small">Tidak semua printer Bluetooth cocok. Jalankan Test Print dan periksa hasilnya sebelum dipakai melayani pelanggan.</p>
      </div>
      <div className="card pad"><h2>Cetak (berlaku untuk semua pengguna)</h2>
        <div className="field"><span>Ukuran kertas bawaan</span><div className="seg">{([58, 80] as const).map((v) => <button type="button" key={v} disabled={!owner} className={pos.settings.paper_mm === v ? 'on' : ''} onClick={() => save({ paper_mm: v }).catch((e) => toast(e.message, 'error'))}>{v} mm</button>)}</div></div>
        <div className="field"><span>Cetak otomatis setelah transaksi berhasil</span><div className="seg">{[true, false].map((v) => <button type="button" key={String(v)} disabled={!owner} className={t.auto_print === v ? 'on' : ''} onClick={() => save({ auto_print: v }).catch((e) => toast(e.message, 'error'))}>{v ? 'ON' : 'OFF'}</button>)}</div></div>
        {!owner && <p className="muted small">Hanya Owner yang dapat mengubah pengaturan ini.</p>}
      </div>
    </div>
  );
}
