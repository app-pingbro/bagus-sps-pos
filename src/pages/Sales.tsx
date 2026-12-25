import { useState } from 'react';
import { Detail } from '../features/sales/SaleDetail';
import { useLiveQueue } from './Sync';
import { usePos } from '../App';
import { useData } from '../lib/store';
import { Badge, LoadError, Modal, Table } from '../components/ui';
import { ReceiptView } from '../components/Receipt';
import { fDateTime, rp } from '../lib/format';
import { PeriodPicker, periodRange, type SalesPeriod } from '../features/sales/PeriodPicker';
import { SalesFilters, STATUSES, type StatusKey } from '../features/sales/SalesFilters';
import { SummaryCards, type SalesSummary } from '../features/sales/SummaryCards';

export default function Sales() {
  const { pos } = usePos();
  const [period, setPeriod] = useState<SalesPeriod>({ label: 'Semua Tanggal' });
  const [f, setF] = useState<{ q: string; status: StatusKey; method: string; cashier: string }>({ q: '', status: '', method: '', cashier: '' });
  const [open, setOpen] = useState<string | null>(null);
  const [local, setLocal] = useState<any>(null);
  const span = periodRange(period);
  const { data, loading, error, reload } = useData<any[]>('sales', span);
  const summary = useData<SalesSummary>('sales_summary', span);
  const queue = useLiveQueue();
  const rows = (data ?? []).filter((s) => STATUSES.find((x) => x.key === f.status)!.match(s) && (!f.method || s.method === f.method) && (!f.cashier || s.cashier === f.cashier) && (!f.q || `${s.number} ${s.customer}`.toLowerCase().includes(f.q.toLowerCase())));
  const select = (key: keyof typeof f, label: string, options: string[]) => (
    <select className="input" aria-label={label} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })}><option value="">{label}: semua</option>{options.map((o) => <option key={o}>{o}</option>)}</select>);
  return (
    <div className="stack">
      <div className="period-bar"><PeriodPicker value={period} onChange={setPeriod} /></div>
      <SummaryCards data={summary.data} until={span.to} />
      {summary.error && !summary.data && <LoadError error={summary.error} onRetry={summary.reload} />}
      <div className="filters">
        <input className="input" placeholder="Cari nomor atau pelanggan…" aria-label="Cari" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        {pos.me.role !== 'cashier' && select('cashier', 'Kasir', [...new Set((data ?? []).map((s) => s.cashier))])}
      </div>
      <SalesFilters counts={summary.data} method={f.method} status={f.status} onMethod={(method) => setF({ ...f, method })} onStatus={(status) => setF({ ...f, status })} />
      {queue.length > 0 && <div className="card pad"><h2>Belum terkirim dari perangkat ini</h2>{queue.map((x) => <button type="button" className="sum linkrow" key={x.id} onClick={() => setLocal(x.receipt)}><span className="mono small">{x.receipt.number}</span><span className="mono">{rp(x.receipt.total)}</span><Badge value={x.status === 'review' ? 'Perlu Ditinjau' : 'Menunggu Sinkron'} /></button>)}</div>}
      {!data && !loading ? <LoadError error={error} onRetry={reload} /> :
        <div className="card"><Table loading={!data} head={['Nomor', 'Waktu', 'Pelanggan', 'Kasir', 'Metode', 'Total', 'Status']}
          rows={rows.map((s) => ({ key: s.id, onClick: () => setOpen(s.id), cells: [<span className="mono small">{s.number}</span>, fDateTime(s.created_at), s.customer, s.cashier, s.method, <b className="mono">{rp(s.total)}</b>, <Badge value={s.status} />] }))} /></div>}
      {(data?.length ?? 0) >= 1000 && <small className="muted">Daftar menampilkan 1.000 transaksi terbaru. Kartu ringkasan tetap menghitung semuanya.</small>}
      {open && <Detail id={open} onClose={() => setOpen(null)} />}
      {local && <Modal wide title="Struk" onClose={() => setLocal(null)}><ReceiptView receipt={local} settings={pos.settings} /></Modal>}
    </div>
  );
}

export { Detail };
