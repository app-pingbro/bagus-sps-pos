import { useState } from 'react';
import { Detail, type DetailMode } from '../features/sales/SaleDetail';
import { SalesTable, type SaleRow } from '../features/sales/SalesTable';
import { useLiveQueue } from './Sync';
import { usePos } from '../App';
import { useData, useStatus } from '../lib/store';
import { useAutoRefresh } from '../lib/useAutoRefresh';
import { Badge, LoadError, Modal } from '../components/ui';
import { ReceiptView } from '../components/Receipt';
import { rp } from '../lib/format';
import { PeriodPicker, periodRange, type SalesPeriod } from '../features/sales/PeriodPicker';
import { SalesFilters, STATUSES, type StatusKey } from '../features/sales/SalesFilters';
import { SummaryCards, type SalesSummary } from '../features/sales/SummaryCards';

export default function Sales() {
  const { pos } = usePos();
  const { online } = useStatus();
  const [period, setPeriod] = useState<SalesPeriod>({ label: 'Semua Tanggal' });
  const [f, setF] = useState<{ q: string; status: StatusKey; method: string; cashier: string }>({ q: '', status: '', method: '', cashier: '' });
  const [open, setOpen] = useState<{ id: string; mode: DetailMode } | null>(null);
  const [local, setLocal] = useState<any>(null);
  const span = periodRange(period);
  const { data, loading, error, reload } = useData<SaleRow[]>('sales', span);
  const summary = useData<SalesSummary>('sales_summary', span);
  const queue = useLiveQueue();
  useAutoRefresh(() => { reload(); summary.reload(); });
  const rows = (data ?? []).filter((s) => STATUSES.find((x) => x.key === f.status)!.match(s) && (!f.method || s.method === f.method) && (!f.cashier || s.cashier === f.cashier) && (!f.q || `${s.number} ${s.customer} ${(s.items ?? []).map((i) => i.name).join(' ')}`.toLowerCase().includes(f.q.toLowerCase())));
  const select = (key: keyof typeof f, label: string, options: string[]) => (
    <select className="input" aria-label={label} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })}><option value="">{label}: semua</option>{options.map((o) => <option key={o}>{o}</option>)}</select>);
  return (
    <div className="stack">
      <div className="period-bar"><PeriodPicker value={period} onChange={setPeriod} /></div>
      <SummaryCards data={summary.data} until={span.to} />
      {summary.error && !summary.data && <LoadError error={summary.error} onRetry={summary.reload} />}
      <div className="filters">
        <input className="input" placeholder="Cari nomor transaksi, pelanggan, atau produk…" aria-label="Cari" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        {select('cashier', 'Kasir', [...new Set((data ?? []).map((s) => s.cashier))])}
      </div>
      <SalesFilters counts={summary.data} method={f.method} status={f.status} onMethod={(method) => setF({ ...f, method })} onStatus={(status) => setF({ ...f, status })} />
      {queue.length > 0 && <div className="card pad"><h2>Belum terkirim dari perangkat ini</h2>{queue.map((x) => <button type="button" className="sum linkrow" key={x.id} onClick={() => setLocal(x.receipt)}><span className="mono small">{x.receipt.number}</span><span className="mono">{rp(x.receipt.total)}</span><Badge value={x.status === 'review' ? 'Perlu Ditinjau' : 'Menunggu Sinkron'} /></button>)}</div>}
      {!data && !loading ? <LoadError error={error} onRetry={reload} /> :
        <SalesTable rows={rows} loading={!data} online={online} owner={pos.me.role === 'owner'} meId={pos.me.id} cashier={pos.me.role === 'cashier'} resetKey={JSON.stringify([f, span])} onOpen={(id, mode) => setOpen({ id, mode })} />}
      {(data?.length ?? 0) >= 1000 && <small className="muted">Daftar menampilkan 1.000 transaksi terbaru. Kartu ringkasan tetap menghitung semuanya.</small>}
      {open && <Detail key={open.id + open.mode} id={open.id} start={open.mode} onClose={() => setOpen(null)} />}
      {local && <Modal wide title="Struk" onClose={() => setLocal(null)}><ReceiptView receipt={local} settings={pos.settings} /></Modal>}
    </div>
  );
}

export { Detail };
