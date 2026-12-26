import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Send, Smartphone } from 'lucide-react';
import { Action, Badge, Field, LoadError, Table, toast } from '../../components/ui';
import { backend } from '../../lib/backend';
import { fDateTime } from '../../lib/format';
import { wa } from './api';

const TONE: Record<string, string> = { antri: 'amber', diproses: 'cyan', terkirim: 'green', gagal: 'red', batal: 'gray' };
const LABEL: Record<string, string> = { antri: 'Antri', diproses: 'Diproses', terkirim: 'Terkirim', gagal: 'Gagal', batal: 'Batal' };
const VARS = '{nama} {nomor} {tanggal} {rincian} {subtotal} {diskon} {total} {dibayar} {sisa} {status} {toko} {footer}';

export function WaSettings() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [tpl, setTpl] = useState<{ invoice: string; payment: string } | null>(null);
  const [device, setDevice] = useState<any>(null);
  const [target, setTarget] = useState('');
  const load = useCallback(async () => {
    try {
      const d = await wa('status');
      setData(d); setError('');
      setTpl((t) => t ?? { invoice: d.tpl_invoice, payment: d.tpl_payment });
    } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { load(); const t = setInterval(() => document.visibilityState === 'visible' && load(), 15000); return () => clearInterval(t); }, [load]);
  if (!data || !tpl) return error ? <LoadError error={error} onRetry={load} /> : <div className="skeleton" style={{ height: 240 }} />;

  const save = async (patch: object, message = 'Pengaturan disimpan') => {
    try { await wa('save', patch); toast(message); await load(); } catch (e: any) { toast(e.message, 'error'); }
  };
  const send = async (body: object) => (await backend()).waSend(body);
  const onOff = (label: string, key: 'active' | 'send_invoice' | 'send_payment') => (
    <div className="field"><span>{label}</span><div className="seg wide">
      {([[true, 'Aktif'], [false, 'Nonaktif']] as const).map(([v, text]) =>
        <button type="button" key={text} aria-pressed={data[key] === v} className={data[key] === v ? 'on' : ''} onClick={() => data[key] !== v && save({ [key]: v })}>{text}</button>)}
    </div></div>
  );

  return (<>
    <div className="card pad narrow"><h2>Notifikasi WhatsApp</h2>
      {onOff('Saklar utama', 'active')}
      <div className="two">{onOff('Invoice setiap transaksi', 'send_invoice')}{onOff('Konfirmasi pelunasan', 'send_payment')}</div>
      <p className="muted small">Dikirim hanya ke pelanggan yang punya nomor WhatsApp valid dan tidak berhenti berlangganan (diatur di Mitra & Pelanggan). Transaksi lama tidak ikut dikirim.</p>
    </div>
    <div className="card pad narrow"><h2>Perangkat Fonnte</h2>
      <p className="muted small">Token tidak diisi di sini. Simpan di Supabase → Edge Functions → Secrets dengan nama FONNTE_TOKEN.</p>
      <div className="row"><Action className="btn" run={async () => { setDevice(null); setDevice(await send({ action: 'device' })); }}><Smartphone size={18} /> Cek Perangkat</Action></div>
      {device && <p className="small"><b>{device.device}</b> · {device.status} · paket {device.package} · kuota {String(device.quota)}</p>}
      <Field label="Nomor untuk tes kirim"><input className="input mono" inputMode="tel" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="08…" /></Field>
      <div className="row"><Action className="btn" disabled={target.replace(/\D/g, '').length < 9} run={async () => { await send({ action: 'test', target }); toast('Pesan tes diterima Fonnte'); }}><Send size={18} /> Kirim Tes</Action></div>
    </div>
    <div className="card pad narrow"><h2>Isi pesan</h2>
      <Field label="Invoice"><textarea className="input mono" rows={14} maxLength={4000} value={tpl.invoice} onChange={(e) => setTpl({ ...tpl, invoice: e.target.value })} /></Field>
      <Field label="Konfirmasi pelunasan (tambahan: {jumlah} {metode})"><textarea className="input mono" rows={10} maxLength={4000} value={tpl.payment} onChange={(e) => setTpl({ ...tpl, payment: e.target.value })} /></Field>
      <p className="muted small">Variabel: {VARS}</p>
      <div className="row">
        <button type="button" className="btn" onClick={() => setTpl({ invoice: data.default_invoice, payment: data.default_payment })}>Kembalikan bawaan</button>
        <Action run={() => save({ tpl_invoice: tpl.invoice, tpl_payment: tpl.payment }, 'Isi pesan disimpan')}>Simpan Isi Pesan</Action></div>
    </div>
    <div className="toolbar"><span className="muted small">Menunggu {data.counts.antri ?? 0} · Terkirim {data.counts.terkirim ?? 0} · Gagal {data.counts.gagal ?? 0} · Pengirim terakhir jalan: {data.last_run ? fDateTime(data.last_run) : 'belum pernah'}</span>
      <div className="row">
        <Action className="btn" run={async () => { const r = await send({ action: 'run' }); toast(`${r.sent} dari ${r.total} pesan terkirim`); await load(); }}><Send size={18} /> Proses Sekarang</Action>
        <button type="button" className="btn icon" aria-label="Muat ulang riwayat" onClick={load}><RefreshCw size={18} /></button></div></div>
    <div className="card"><Table head={['Waktu', 'Pelanggan', 'Jenis', 'Nomor transaksi', 'Status', 'Aksi']} empty="Belum ada pesan."
      rows={data.items.map((m: any) => ({ key: m.id, cells: [fDateTime(m.created_at), <><b>{m.name}</b><div className="small muted mono">{m.phone}</div></>, m.kind === 'invoice' ? 'Invoice' : 'Pelunasan', <span className="mono small">{m.number}</span>,
        <><Badge value={LABEL[m.status]} tone={TONE[m.status]} />{m.response && <div className="small muted">{m.response}</div>}</>,
        m.status === 'gagal' || m.status === 'batal' ? <Action className="btn" run={async () => { await wa('retry', { id: m.id }); toast('Masuk antrean'); await load(); }}>Kirim ulang</Action>
          : m.status === 'antri' ? <Action className="btn" run={async () => { await wa('cancel', { id: m.id }); await load(); }}>Batalkan</Action> : '—'] }))} /></div>
  </>);
}
