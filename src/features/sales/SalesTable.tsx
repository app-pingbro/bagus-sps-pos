import { useEffect, useState } from 'react';
import { ArrowUpDown, ArrowUp, ArrowDown, User, CalendarDays, Eye, Printer, Wallet, Undo2, Trash2, Banknote, QrCode, Landmark, Split, Clock, CircleCheck, CircleX, CircleDashed, ChevronLeft, ChevronRight } from 'lucide-react';
import { fDate, fTime, qty, rp } from '../../lib/format';
import type { DetailMode } from './SaleDetail';
import { SalesList } from './SalesList';
import { useMedia } from '../../lib/useMedia';

export type SaleRow = { id: string; number: string; created_at: string; cashier: string; cashier_id: string; customer: string; method: string; total: number; due: number; returned: number; status: string; items?: { name: string; qty: number }[] };

export const METHOD: Record<string, [typeof Banknote, string, string]> = {
  tunai: [Banknote, 'Tunai', 'green'], qris: [QrCode, 'QRIS', 'violet'], transfer: [Landmark, 'Transfer', 'cyan'],
  gabungan: [Split, 'Split', 'pink'], kredit: [Clock, 'Kredit', 'gray'],
};
export const STATUS: Record<string, [typeof Banknote, string, string]> = {
  Lunas: [CircleCheck, 'Lunas', 'green'], Sebagian: [CircleDashed, 'DP', 'cyan'], 'Belum Dibayar': [Clock, 'Belum Dibayar', 'amber'],
  Diretur: [Undo2, 'Diretur', 'pink'], Dibatalkan: [CircleX, 'Dibatalkan', 'red'],
};
export const totalQty = (s: SaleRow) => (s.items ?? []).reduce((n, i) => n + Number(i.qty), 0);
const productText = (s: SaleRow) => (s.items ?? []).map((i) => i.name).join(', ');

const COLUMNS: [string, (s: SaleRow) => string | number][] = [
  ['Kasir', (s) => s.cashier], ['Tanggal', (s) => s.created_at], ['Pelanggan', (s) => s.customer], ['Produk', productText],
  ['Qty', totalQty], ['Metode', (s) => s.method], ['Total', (s) => s.total], ['Status', (s) => STATUS[s.status]?.[1] ?? s.status],
];
const SIZES = [20, 50, 100];

export type SaleAction = { label: string; Icon: typeof Eye; tone: string; disabled: boolean; run: () => void };
type Props = { rows: SaleRow[]; loading: boolean; online: boolean; owner: boolean; meId: string; cashier: boolean; resetKey: string; onOpen: (id: string, mode: DetailMode) => void };

export function SalesTable({ rows, loading, online, owner, meId, cashier, resetKey, onOpen }: Props) {
  const compact = useMedia('(max-width:1100px)');
  const [sort, setSort] = useState({ col: 1, dir: -1 });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(SIZES[0]);
  useEffect(() => setPage(1), [resetKey, size, sort]);
  const value = COLUMNS[sort.col][1];
  const sorted = [...rows].sort((a, b) => { const x = value(a), y = value(b); return sort.dir * (typeof x === 'number' ? x - (y as number) : String(x).localeCompare(String(y), 'id')); });
  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const current = Math.min(page, pages);
  const view = sorted.slice((current - 1) * size, current * size);
  const numbers = [...new Set([1, current - 1, current, current + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);

  // Kasir boleh melihat & mencetak semua transaksi; pelunasan, retur, dan batal hanya pada transaksinya sendiri (aturan server).
  const actionsFor = (s: SaleRow): SaleAction[] => {
    const act = (label: string, Icon: typeof Eye, mode: DetailMode, tone = '', needsNet = false): SaleAction =>
      ({ label, Icon, tone, disabled: needsNet && !online, run: () => onOpen(s.id, mode) });
    const mine = !cashier || s.cashier_id === meId;
    return [act('Detail', Eye, 'view'), act('Cetak Struk', Printer, 'struk'),
      ...(mine && s.due > 0 ? [act('Terima Pembayaran', Wallet, 'settle', 'blue', true)] : []),
      ...(mine && s.status !== 'Dibatalkan' ? [act(owner ? 'Retur' : 'Ajukan Retur', Undo2, 'return', 'orange', true)] : []),
      ...(mine && s.status !== 'Dibatalkan' && s.status !== 'Diretur' ? [act(owner ? 'Batalkan' : 'Ajukan Pembatalan', Trash2, 'void', 'red', true)] : [])];
  };

  if (loading) return <div className="card pad">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skeleton" />)}</div>;
  return (
    <>
      {compact && rows.length > 0 ? <SalesList rows={view} actionsFor={actionsFor} onOpen={(id) => onOpen(id, 'view')} /> :
      <div className="card sales-table">
        {!rows.length ? <div className="empty">Belum ada transaksi.</div> :
          <table>
            <thead><tr>
              {COLUMNS.map(([label], i) => {
                const on = sort.col === i, Icon = !on ? ArrowUpDown : sort.dir > 0 ? ArrowUp : ArrowDown;
                return <th key={label} className={`c-${label.toLowerCase()}`} aria-sort={on ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}>
                  <button type="button" onClick={() => setSort({ col: i, dir: on ? -sort.dir : 1 })}>{label}<Icon size={13} aria-hidden="true" /></button></th>;
              })}
              <th className="c-aksi">Aksi</th>
            </tr></thead>
            <tbody>{view.map((s) => {
              const items = s.items ?? [];
              const [MIcon, method, mTone] = METHOD[s.method] ?? [Wallet, s.method, 'gray'];
              const [SIcon, status, sTone] = STATUS[s.status] ?? STATUS['Belum Dibayar'];
              return (
                <tr key={s.id} className="click" title={s.number} onClick={() => onOpen(s.id, 'view')}>
                  <td data-label="Kasir"><span className="ic"><User size={15} />{s.cashier}</span></td>
                  <td data-label="Tanggal"><span className="ic"><CalendarDays size={15} /><span className="two-line"><span>{fDate(s.created_at)}</span><small>{fTime(s.created_at)}</small></span></span></td>
                  <td data-label="Pelanggan"><span className="ic"><User size={15} /><b className="cust">{s.customer}</b></span></td>
                  <td data-label="Produk"><span className="two-line product-cell">
                    {items.length > 1 ? <><b>{items.length} produk</b><small>{productText(s)}</small></> : <b>{items[0]?.name ?? '—'}</b>}</span></td>
                  <td data-label="Qty" className="c-qty">{items.length ? qty(totalQty(s)) : '—'}</td>
                  <td data-label="Metode"><span className={`tag-badge ${mTone}`}><MIcon size={14} />{method}</span></td>
                  <td data-label="Total" className="c-total"><b>{rp(s.total)}</b></td>
                  <td data-label="Status"><span className={`tag-badge ${sTone}`}><SIcon size={14} />{status}</span></td>
                  <td data-label="Aksi" className="c-aksi"><span className="acts">
                    {actionsFor(s).map((a) => <button type="button" key={a.label} className={`act ${a.tone}`} aria-label={`${a.label} ${s.number}`} title={a.disabled ? `${a.label} membutuhkan internet` : a.label}
                      disabled={a.disabled} onClick={(e) => { e.stopPropagation(); a.run(); }}><a.Icon size={16} /></button>)}
                  </span></td>
                </tr>);
            })}</tbody>
          </table>}
      </div>}
      <div className="pager">
        <span className="muted">Menampilkan {view.length} dari {rows.length.toLocaleString('id-ID')} data</span>
        <nav aria-label="Halaman">
          <button type="button" className="btn icon" aria-label="Halaman sebelumnya" disabled={current === 1} onClick={() => setPage(current - 1)}><ChevronLeft size={16} /></button>
          {numbers.map((n, i) => <span key={n}>{i > 0 && n - numbers[i - 1] > 1 && <span className="muted">…</span>}
            <button type="button" className={`btn icon ${n === current ? 'primary' : ''}`} aria-current={n === current ? 'page' : undefined} onClick={() => setPage(n)}>{n}</button></span>)}
          <button type="button" className="btn icon" aria-label="Halaman berikutnya" disabled={current === pages} onClick={() => setPage(current + 1)}><ChevronRight size={16} /></button>
        </nav>
        <select className="input" aria-label="Jumlah baris per halaman" value={size} onChange={(e) => setSize(Number(e.target.value))}>{SIZES.map((n) => <option key={n} value={n}>{n} / halaman</option>)}</select>
      </div>
    </>
  );
}
