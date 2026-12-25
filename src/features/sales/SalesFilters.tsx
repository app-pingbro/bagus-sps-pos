import { Banknote, QrCode, Landmark, CreditCard, Split } from 'lucide-react';
import type { SalesSummary } from './SummaryCards';

// EDC belum menjadi metode di checkout; tombolnya disiapkan dan hitungannya mengikuti data.
const METHODS = [
  { key: '', label: 'Semua' }, { key: 'tunai', label: 'Tunai', Icon: Banknote }, { key: 'qris', label: 'QRIS', Icon: QrCode },
  { key: 'transfer', label: 'Transfer', Icon: Landmark }, { key: 'edc', label: 'EDC', Icon: CreditCard }, { key: 'gabungan', label: 'Split Bayar', Icon: Split },
];
export const STATUSES = [
  { key: '', label: 'Semua', match: () => true },
  { key: 'lunas', label: 'Lunas', match: (s: Row) => s.status === 'Lunas' },
  { key: 'piutang', label: 'Piutang', match: (s: Row) => s.due > 0 },
  { key: 'batal', label: 'Pengembalian / Batal', match: (s: Row) => s.status === 'Dibatalkan' || s.status === 'Diretur' },
] as const;
type Row = { status: string; due: number };
export type StatusKey = (typeof STATUSES)[number]['key'];

type Props = { counts?: SalesSummary; method: string; status: StatusKey; onMethod: (v: string) => void; onStatus: (v: StatusKey) => void };

export function SalesFilters({ counts, method, status, onMethod, onStatus }: Props) {
  // jumlah dihitung database untuk periode terpilih; "–" selama belum termuat
  const n = (group: 'methods' | 'statuses', key: string) => (!counts?.[group] ? '–' : (key ? counts[group]![key] ?? 0 : counts.total ?? 0).toLocaleString('id-ID'));
  return (
    <div className="sales-filters">
      <div className="method-row" role="group" aria-label="Filter metode pembayaran">
        <span>Metode:</span>
        {METHODS.map(({ key, label, Icon }) => (
          <button type="button" key={key} className={`pill-filter m-${key || 'all'}`} aria-pressed={method === key} onClick={() => onMethod(key)}>
            {Icon && <Icon size={16} aria-hidden="true" />}{label}<em>{n('methods', key)}</em>
          </button>))}
      </div>
      <div className="status-tabs" role="tablist" aria-label="Filter status transaksi">
        {STATUSES.map(({ key, label }) => (
          <button type="button" role="tab" key={key} aria-selected={status === key} onClick={() => onStatus(key)}>{label}<em>{n('statuses', key)}</em></button>))}
      </div>
    </div>
  );
}
