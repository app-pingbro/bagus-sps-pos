import { useCallback, useEffect, useState } from 'react';
import { invalidate, useStatus } from '../../lib/store';
import { tools } from '../../lib/tools';
import { Action, Field, LoadError, Money, Table, toast } from '../../components/ui';
import { day, fDateTime, rp } from '../../lib/format';

type Account = { id: string; name: string; amount: number };
const fDay = (d?: string | null) => (d ? d.split('-').reverse().join('/') : '—');

export function OpeningBalance() {
  const { online } = useStatus();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [date, setDate] = useState(day());
  const [amounts, setAmounts] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');
  const load = useCallback(async () => {
    try {
      const d = await tools('opening_get');
      setData(d); setError(''); setNote('');
      // default: tanggal tersimpan, tetapi tidak setelah transaksi kas pertama
      const wanted = d.date ?? day();
      setDate(d.first_entry && d.first_entry < wanted ? d.first_entry : wanted);
      setAmounts(Object.fromEntries(d.accounts.map((a: Account) => [a.id, a.amount])));
    } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!data) return error ? <LoadError error={error} onRetry={load} /> : <div className="skeleton" style={{ height: 240 }} />;
  const total = data.accounts.reduce((s: number, a: Account) => s + (amounts[a.id] ?? 0), 0);
  const exists = !!data.date;
  const changed = date !== data.date || data.accounts.some((a: Account) => (amounts[a.id] ?? 0) !== a.amount);
  const save = async () => {
    const lines = data.accounts.map((a: Account) => `${a.name}: ${rp(amounts[a.id] ?? 0)}`).join('\n');
    if (!window.confirm(`Simpan saldo awal per ${fDay(date)}?\n\n${lines}\n\nTotal modal awal: ${rp(total)}`)) return;
    await tools('opening_set', { date, note, lines: data.accounts.map((a: Account) => ({ account_id: a.id, amount: amounts[a.id] ?? 0 })) });
    invalidate(); toast('Saldo awal disimpan'); await load();
  };
  return (
    <>
      <div className="card pad narrow">
        <h2>Saldo Awal Modal / Kas / Bank</h2>
        <p className="muted small">Isi uang yang benar-benar ada sebelum transaksi pertama pada tanggal mulai. Saldo awal bukan omzet atau pendapatan. Isi 0 untuk akun yang tidak dipakai.</p>
        <Field label="Tanggal mulai pencatatan"><input type="date" className="input" value={date} max={data.first_entry ?? day()} onChange={(e) => setDate(e.target.value)} /></Field>
        {data.first_entry && <p className="muted small">Transaksi kas pertama tercatat {fDay(data.first_entry)}, jadi tanggal mulai paling lambat tanggal itu. Bila modal awal pernah dicatat sebagai Pemasukan lain atau Koreksi saldo, jangan diisikan lagi di sini.</p>}
        <div className="two">{data.accounts.map((a: Account) => <Field key={a.id} label={`Saldo awal ${a.name}`}><Money value={amounts[a.id] ?? 0} onChange={(v) => setAmounts({ ...amounts, [a.id]: v })} /></Field>)}</div>
        <div className="sum total"><span>Total Modal Awal</span><b className="mono">{rp(total)}</b></div>
        <Field label={exists ? 'Alasan perubahan' : 'Catatan (opsional)'}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {!online && <div className="alert amber">Saldo awal membutuhkan koneksi internet.</div>}
        <Action disabled={!online || !date || !changed || (exists && !note.trim()) || (!exists && !total)} run={save}>{exists ? 'Simpan Perubahan' : 'Simpan Saldo Awal'}</Action>
      </div>
      <h3>Riwayat perubahan</h3>
      <div className="card opening-history"><Table head={['Waktu', 'Oleh', 'Tanggal mulai', 'Perubahan', 'Total', 'Catatan']} empty="Belum ada riwayat."
        rows={data.history.map((h: any) => ({ key: String(h.id), cells: [fDateTime(h.created_at), h.who ?? '—',
          h.data.date_before && h.data.date_before !== h.data.date_after ? `${fDay(h.data.date_before)} → ${fDay(h.data.date_after)}` : fDay(h.data.date_after),
          h.data.lines.length ? <span className="two-line">{h.data.lines.map((l: any) => <small key={l.account_id}>{l.name}: {rp(l.before)} → {rp(l.after)}</small>)}</span> : 'Tanggal saja',
          <b className="mono">{rp(h.data.total)}</b>, h.data.note || '—'] }))} /></div>
    </>
  );
}
