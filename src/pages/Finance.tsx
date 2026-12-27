import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { usePos } from '../App';
import { useData, useStatus, write } from '../lib/store';
import { backend } from '../lib/backend';
import { OpeningBalance } from '../features/finance/OpeningBalance';
import { compress } from '../lib/image';
import { Action, Badge, Field, FilePick, LoadError, Money, ProofLink, Table, Tabs, toast } from '../components/ui';
import { toExcel, toPdf } from '../lib/export';
import { PERIODS, addDays, day, fDateTime, range, rp, type Period } from '../lib/format';

const uploadProof = async (f: File) => (await backend()).upload('proofs', `${crypto.randomUUID()}.jpg`, await compress(f));
const KINDS: Record<string, string> = { expense: 'Pengeluaran', income: 'Pemasukan lain', transfer: 'Transfer antar akun', adjustment: 'Koreksi saldo' };
const entryType = (t: string) => (t === 'opening' ? 'Saldo awal' : t);

export default function Finance() {
  const { pos } = usePos();
  const owner = pos.me.role === 'owner';
  const mgr = pos.me.role !== 'cashier';
  const [params, setParams] = useSearchParams();
  const tabs = mgr ? ['Kas & Bank', 'Catat Kas', ...(owner ? ['Saldo Awal'] : []), 'Laporan', 'Audit Kas'] : ['Catat Kas'];
  const tab = tabs.includes(params.get('tab') ?? '') ? params.get('tab')! : tabs[0];
  return (
    <div className="stack">
      <Tabs items={tabs} value={tab} onChange={(v) => setParams({ tab: v })} />
      {tab === 'Catat Kas' && <Entry owner={owner} />}
      {tab === 'Saldo Awal' && <OpeningBalance />}
      {tab === 'Kas & Bank' && <Balances />}
      {tab === 'Laporan' && <Reports />}
      {tab === 'Audit Kas' && <Audit />}
    </div>
  );
}

function Balances() {
  const [period, setPeriod] = useState<Period>('7 Hari');
  const { data, loading, error, reload } = useData('finance', range(period));
  if (!data) return loading ? <div className="skeleton" style={{ height: 240 }} /> : <LoadError error={error} onRetry={reload} />;
  return (
    <>
      <div className="stats">{data.accounts.map((a: any) => <div className={`card stat ${a.type === 'cash' ? 'g' : a.type === 'bank' ? 'c' : 'm'}`} key={a.id}><div className="stat-head">{a.name}</div><b className="mono">{rp(a.balance)}</b><small className="muted">Saldo berjalan</small></div>)}</div>
      <Tabs items={PERIODS.slice(0, 5) as unknown as Period[]} value={period} onChange={setPeriod} />
      <div className="card"><Table head={['Waktu', 'Akun', 'Jenis', 'Keterangan', 'Nominal', 'Bukti']}
        rows={data.entries.map((e: any) => ({ key: e.id, cells: [fDateTime(e.created_at), e.account, entryType(e.type), e.note, <b className={`mono ${e.amount < 0 ? 'red' : 'green'}`}>{rp(e.amount)}</b>, <ProofLink path={e.proof_path} />] }))} /></div>
      {data.entries.length >= 300 && <small className="muted">Daftar menampilkan 300 catatan terbaru. Saldo tetap menghitung semuanya; daftar lengkap ada di Laporan Keuangan.</small>}
    </>
  );
}

function Entry({ owner }: { owner: boolean }) {
  const { pos } = usePos();
  const { online } = useStatus();
  const role = pos.me.role;
  const kinds = owner ? ['expense', 'income', 'transfer', 'adjustment'] : role === 'admin' ? ['expense', 'adjustment'] : ['expense'];
  const init = () => ({ kind: 'expense', account_id: pos.accounts[0]?.id, to_account_id: pos.accounts[1]?.id, category_id: pos.expense_categories[0]?.id, amount: 0, fee: 0, note: '', proof_path: '' });
  const [f, set] = useState(init);
  const [sign, setSign] = useState(1);
  const overLimit = role === 'cashier' && f.amount > pos.settings.cashier_expense_limit;
  const needs = overLimit || (role === 'admin' && f.kind === 'adjustment');
  const acc = (key: 'account_id' | 'to_account_id', label: string) => <Field label={label}><select className="input" value={f[key]} onChange={(e) => set({ ...f, [key]: e.target.value })}>{pos.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>;
  return (
    <div className="card pad narrow">
      <h2>Catat Kas</h2>
      <Field label="Jenis"><select className="input" value={f.kind} onChange={(e) => set({ ...f, kind: e.target.value })}>{kinds.map((k) => <option key={k} value={k}>{KINDS[k]}</option>)}</select></Field>
      <div className="two">{acc('account_id', f.kind === 'transfer' ? 'Dari akun' : 'Akun')}{f.kind === 'transfer' && acc('to_account_id', 'Ke akun')}
        {f.kind === 'expense' && <Field label="Kategori"><select className="input" value={f.category_id} onChange={(e) => set({ ...f, category_id: e.target.value })}>{pos.expense_categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
        {f.kind === 'adjustment' && <Field label="Arah"><select className="input" value={sign} onChange={(e) => setSign(Number(e.target.value))}><option value={1}>Tambah saldo</option><option value={-1}>Kurangi saldo</option></select></Field>}
        <Field label="Nominal"><Money value={f.amount} onChange={(v) => set({ ...f, amount: v })} /></Field>
        {f.kind === 'transfer' && <Field label="Potongan biaya" hint="Mis. biaya pencairan QRIS"><Money value={f.fee} onChange={(v) => set({ ...f, fee: v })} /></Field>}</div>
      <Field label="Keterangan"><input className="input" value={f.note} onChange={(e) => set({ ...f, note: e.target.value })} /></Field>
      <FilePick label="Bukti" hint="Opsional" name={f.proof_path ? 'Bukti terunggah' : undefined} onPick={async (file) => { try { const p = await uploadProof(file); set((v) => ({ ...v, proof_path: p })); } catch (e: any) { toast(e.message, 'error'); } }} />
      {needs && <div className="alert amber">Tindakan ini perlu persetujuan Owner.</div>}
      {!online && <div className="alert amber">Pencatatan kas membutuhkan koneksi internet.</div>}
      <Action disabled={!online || !f.amount || !f.note.trim()} run={async () => {
        const r = await write('cash', { ...f, amount: f.kind === 'adjustment' ? f.amount * sign : f.amount });
        toast(r.pending ? 'Pengajuan dikirim ke Owner' : 'Tercatat', r.pending ? 'warn' : 'ok'); set(init());
      }}>{needs ? 'Ajukan Persetujuan' : 'Simpan'}</Action>
    </div>
  );
}

function Reports() {
  const { pos } = usePos();
  const profit = pos.me.role === 'owner' || pos.me.can_view_profit;
  const names: Record<string, string> = { penjualan: 'Laporan Penjualan', stok: 'Laporan Produk & Stok', mutasi: 'Laporan Mutasi Stok', ...(profit ? { keuangan: 'Laporan Keuangan' } : {}), audit: 'Laporan Audit Kas' };
  const [kind, setKind] = useState('penjualan');
  const [period, setPeriod] = useState<Period>('Bulan Ini');
  const [custom, setCustom] = useState({ from: day(), to: day() });
  const { data: raw, loading, error, reload } = useData('report', { kind, ...range(period, custom) });
  const data = raw && kind === 'keuangan' ? { ...raw, rows: raw.rows.map((r: any) => ({ ...r, Jenis: entryType(r.Jenis) })) } : raw;
  const cols = Object.keys(data?.rows[0] ?? {});
  return (
    <>
      <div className="filters"><select className="input" aria-label="Jenis laporan" value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(names).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <Tabs items={PERIODS} value={period} onChange={setPeriod} />
      {period === 'Khusus' && <div className="row"><input type="date" className="input" aria-label="Dari" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /><input type="date" className="input" aria-label="Sampai" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></div>}
      {!data ? (loading ? <div className="skeleton" style={{ height: 240 }} /> : <LoadError error={error} onRetry={reload} />) : <>
        <div className="row"><Action run={() => toPdf(pos.settings.store_name, names[kind], data)}>Ekspor PDF</Action><Action className="btn" run={() => toExcel(pos.settings.store_name, names[kind], data)}>Ekspor Excel</Action></div>
        <div className="card pad">{Object.entries(data.summary).map(([k, v]) => <div className="sum" key={k}><span className="muted">{k}</span><b className="mono">{/Jumlah|Baris/.test(k) ? String(v) : rp(v as number)}</b></div>)}</div>
        <div className="card"><Table head={cols} rows={data.rows.map((r: any, i: number) => ({ key: String(i), cells: cols.map((c) => typeof r[c] === 'number' ? <span className="mono">{r[c].toLocaleString('id-ID')}</span> : r[c]) }))} /></div>
      </>}
    </>
  );
}

function Audit() {
  const { pos } = usePos();
  const { online, pending } = useStatus();
  const { data, loading, error, reload } = useData('finance', { from: day(), to: day() });
  const [from, setFrom] = useState(addDays(day(), -6));
  const [actual, setActual] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');
  const [proof, setProof] = useState('');
  if (!data) return loading ? <div className="skeleton" style={{ height: 240 }} /> : <LoadError error={error} onRetry={reload} />;
  const complete = data.accounts.every((a: any) => actual[a.id] !== undefined);
  return (
    <>
      {pending > 0 && <div className="alert amber">Masih ada {pending} transaksi di perangkat ini yang belum tersinkron.</div>}
      <div className="card pad"><h2>Audit kas mingguan</h2>
        <Field label="Periode mulai"><input type="date" className="input" value={from} max={day()} onChange={(e) => setFrom(e.target.value)} /></Field>
        {data.accounts.map((a: any) => { const v = actual[a.id]; return (
          <div className="auditline" key={a.id}><div><b>{a.name}</b><small className="muted">Menurut aplikasi</small><b className="mono">{rp(a.balance)}</b></div>
            <Field label="Saldo aktual"><Money value={v ?? 0} onChange={(n) => setActual({ ...actual, [a.id]: n })} /></Field>
            <div><small className="muted">Selisih</small><b className={`mono ${v !== undefined && v !== a.balance ? 'red' : ''}`}>{v === undefined ? '—' : rp(v - a.balance)}</b></div></div>); })}
        <Field label="Catatan"><input className="input" placeholder="Telusuri: belum tercatat, ganda, salah input, biaya bank, tertunda" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <FilePick label="Bukti" hint="Foto hitungan uang / mutasi bank" name={proof ? 'Bukti terunggah' : undefined} onPick={async (f) => { try { setProof(await uploadProof(f)); } catch (e: any) { toast(e.message, 'error'); } }} />
        <Action disabled={!online || !complete} run={async () => {
          const r = await write('audit', { from, note, proof_path: proof, lines: data.accounts.map((a: any) => ({ account_id: a.id, actual: actual[a.id] })) });
          const ok = r.lines.every((l: any) => l.diff === 0); toast(ok ? 'Status: Sesuai' : 'Status: Perlu Pemeriksaan', ok ? 'ok' : 'warn'); setActual({}); setNote(''); setProof('');
        }}>Simpan Audit</Action>
        <p className="muted small">Selisih dikoreksi lewat Catat Kas → Koreksi saldo ({pos.me.role === 'owner' ? 'langsung' : 'menunggu persetujuan Owner'}).</p></div>
      <div className="card"><Table head={['Waktu', 'Periode', 'Selisih', 'Status', 'Pemeriksa', 'Catatan', 'Bukti']}
        rows={data.audits.map((a: any) => ({ key: a.id, cells: [fDateTime(a.created_at), `${a.period_from} – sekarang`, <b className="mono">{rp(a.difference)}</b>, <Badge value={a.status} />, a.by, a.note || '—', <ProofLink path={a.proof_path} />] }))} /></div>
    </>
  );
}
