import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, Receipt, TrendingUp, Wallet, Landmark, QrCode, ArrowDownLeft, ArrowUpRight, Plus, AlertCircle } from 'lucide-react';
import { usePos } from '../App';
import { useData } from '../lib/store';
import { useAutoRefresh } from '../lib/useAutoRefresh';
import { Badge, LoadError, Tabs } from '../components/ui';
import { PERIODS, range, rp, qty, fDate, fDateTime, fTime, day, type Period } from '../lib/format';

function Stat({ tone, label, value, note, Icon, noteTone }: any) {
  return <div className={`card stat ${tone}`}><div className="stat-head"><span>{label}</span><Icon size={16} /></div><b className="mono">{value}</b><small className={noteTone}>{note}</small></div>;
}

function Chart({ data, gross }: { data: any[]; gross: boolean }) {
  const series = [['revenue', 'Omzet', 'y'], ...(gross ? [['gross', 'Laba Kotor', 'm']] : []), ['expense', 'Pengeluaran', 'c']] as const;
  const max = Math.max(1, ...data.flatMap((d) => series.map(([k]) => Number(d[k] ?? 0))));
  return (
    <div className="card chart">
      <header><div><h2>{gross ? 'Omzet & Keuntungan Kotor' : 'Omzet & Pengeluaran'}</h2><small className="muted">Per hari (WITA)</small></div>
        <div className="legend">{series.map(([k, l, c]) => <span key={k}><i className={c} />{l}</span>)}</div></header>
      <div className="bars" role="img" aria-label={data.map((d) => `${fDate(d.date)} omzet ${rp(d.revenue)}`).join(', ')}>
        {data.map((d) => <div className="bar-group" key={d.date} title={`${fDate(d.date)}\n` + series.map(([k, l]) => `${l}: ${rp(d[k])}`).join('\n')}>
          <div className="bar-set">{series.map(([k, , c]) => <i key={k} className={c} style={{ height: `${Math.max(0, (Number(d[k] ?? 0) / max) * 100)}%`, borderWidth: Number(d[k]) > 0 ? undefined : 0 }} />)}</div>
          <small className={d.date === day() ? 'now' : ''}>{fDate(d.date, data.length > 10 ? { day: 'numeric' } : { day: 'numeric', month: 'short' })}</small></div>)}
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { pos } = usePos();
  const [period, setPeriod] = useState<Period>('Hari Ini');
  const [custom, setCustom] = useState({ from: day(), to: day() });
  const { data: d, loading, error, reload } = useData('dashboard', range(period, custom));
  useAutoRefresh(reload, 60000);
  const mgr = pos.me.role !== 'cashier';
  const acc = (type: string) => d?.accounts?.filter((a: any) => a.type === type).reduce((s: number, a: any) => s + a.balance, 0) ?? 0;
  const delta = d && d.previous ? ((d.revenue - d.previous) / d.previous) * 100 : null;
  return (
    <div className="stack">
      <div className="toolbar"><Tabs items={PERIODS} value={period} onChange={setPeriod} /><Link className="btn primary lg" to="/kasir"><Plus size={18} /> Buka Kasir</Link></div>
      {period === 'Khusus' && <div className="row"><input type="date" className="input" aria-label="Dari" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /><input type="date" className="input" aria-label="Sampai" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></div>}
      {!d ? (loading ? <div className="skeleton" style={{ height: 360 }} /> : <LoadError error={error} onRetry={reload} />) : <>
        <div className="stats">
          <Stat tone="y" label={`Omzet ${period}`} value={rp(d.revenue)} Icon={Banknote} noteTone={delta != null && delta < 0 ? 'red' : 'green'} note={delta == null ? 'Belum ada pembanding' : `${delta >= 0 ? '+' : ''}${delta.toFixed(1).replace('.', ',')}% vs periode lalu`} />
          <Stat tone="c" label="Jumlah Transaksi" value={d.count} Icon={Receipt} note={`Rata-rata ${rp(d.count ? d.revenue / d.count : 0)}`} />
          {d.gross != null && <Stat tone="m" label="Keuntungan Kotor" value={rp(d.gross)} Icon={TrendingUp} noteTone="pink" note={`Margin ${d.revenue ? ((d.gross * 100) / d.revenue).toFixed(1).replace('.', ',') : 0}%`} />}
          {mgr && <>
            <Stat tone="g" label="Saldo Kas Tunai" value={rp(acc('cash'))} Icon={Wallet} note="Posisi terkini" />
            <Stat tone="c" label="Saldo Bank" value={rp(acc('bank'))} Icon={Landmark} note="Posisi terkini" />
            <Stat tone="m" label="Saldo QRIS" value={rp(acc('qris'))} Icon={QrCode} note="Siap cair ke bank" />
            <Stat tone="y" label="Piutang Pelanggan" value={rp(d.receivable)} Icon={ArrowDownLeft} noteTone="amber" note={`${d.receivable_count} faktur belum lunas`} />
            <Stat tone="r" label="Utang Supplier" value={rp(d.debt)} Icon={ArrowUpRight} noteTone="red" note={`${d.debt_count} nota belum lunas`} />
          </>}
        </div>
        {mgr && <div className="cols-chart">
          <Chart data={d.chart} gross={d.gross != null} />
          <div className="card pad"><header className="between"><h2>Audit Kas Mingguan</h2>{d.audit && <Badge value={d.audit.status} />}</header>
            {d.audit ? <>
              {d.audit.status !== 'Sesuai' && <div className="alert red"><AlertCircle size={16} /><div><b>Selisih {rp(d.audit.difference)}</b><div>Audit {fDate(d.audit.created_at)} oleh {d.audit.by}.</div></div></div>}
              {d.audit.lines.map((l: any) => <div className="sum" key={l.account_id}><span className="muted">{l.name}</span><b className="mono">{rp(l.diff)}</b></div>)}
            </> : <p className="muted">Belum pernah dilakukan audit kas.</p>}
            <Link className="btn block" to="/keuangan?tab=Audit Kas">Tinjau Audit Kas</Link></div>
        </div>}
        <div className="cols-3">
          {mgr && <div className="card pad"><h2>Stok Menipis & Habis</h2>{d.low.length ? d.low.map((p: any) => <div className="sum" key={p.name}><span>{p.name}</span><Badge value={`${qty(p.qty)} ${p.unit}`} tone={p.qty <= 0 ? 'red' : 'amber'} /></div>) : <p className="muted">Semua stok aman.</p>}</div>}
          <div className="card pad"><h2>Transaksi Terbaru</h2>{d.recent.length ? d.recent.map((s: any) => <Link to="/rekap" className="sum" key={s.id}><span><b className="mono small">{s.number}</b><br /><small className="muted">{s.customer}</small></span><span className="right"><b className="mono small">{rp(s.total)}</b><br /><Badge value={s.status} /></span></Link>) : <p className="muted">Belum ada transaksi.</p>}</div>
          {mgr && <div className="card pad"><h2>Aktivitas Terkini</h2>{d.activity.map((a: any, i: number) => <div className="activity" key={i}><i /><span><b>{a.who}</b> {a.action.replaceAll('_', ' ')} {a.detail}<br /><small className="mono muted">{fTime(a.created_at)}</small></span></div>)}</div>}
          {mgr && <div className="card pad"><h2>Produk Terlaris</h2>{d.top.length ? d.top.map((p: any) => <div className="sum" key={p.name}><span>{p.name}</span><b className="mono">{rp(p.total)}</b></div>) : <p className="muted">Belum ada penjualan.</p>}</div>}
          {mgr && <div className="card pad"><h2>Pembayaran per Metode</h2>{d.methods.length ? d.methods.map((p: any) => <div className="sum" key={p.method}><span style={{ textTransform: 'capitalize' }}>{p.method}</span><b className="mono">{rp(p.total)}</b></div>) : <p className="muted">Belum ada pembayaran.</p>}
            <h3>Pengeluaran terbaru</h3>{d.expenses.map((e: any, i: number) => <div className="sum" key={i}><span>{e.note}<br /><small className="muted">{fDateTime(e.created_at)}</small></span><b className="mono">{rp(e.amount)}</b></div>)}</div>}
          {mgr && <div className="card pad"><h2>Omzet Bulanan</h2>{d.monthly.map((m: any) => <div className="sum" key={m.date}><span>{fDate(m.date + '-15', { month: 'long', year: 'numeric' })}</span><b className="mono">{rp(m.revenue)}</b></div>)}</div>}
        </div>
      </>}
    </div>
  );
}
