import { Wallet, TrendingUp, Banknote, Hourglass, Lock } from 'lucide-react';
import { fDate, rp } from '../../lib/format';

/** Kolom yang tidak boleh dilihat peran ini tidak dikirim server sama sekali. */
export type SalesSummary = { omzet: number; count: number; piutang: number; piutang_count: number; laci?: number; hpp?: number; expense?: number; net_profit?: number; total?: number; methods?: Record<string, number>; statuses?: Record<string, number> };

export function SummaryCards({ data, until }: { data?: SalesSummary; until: string }) {
  const cards = [
    { tone: 'y', Icon: Wallet, label: 'Total Omzet', value: data?.omzet, note: data && `${data.count} transaksi, setelah diskon & retur` },
    { tone: 'c', Icon: TrendingUp, label: 'Net Profit', value: data?.net_profit, locked: 'Hanya Owner', note: data?.hpp !== undefined && `HPP ${rp(data.hpp)} · Biaya ${rp(data.expense)}` },
    { tone: 'g', Icon: Banknote, label: 'Uang Laci', value: data?.laci, locked: 'Hanya Owner & Admin', note: data?.laci !== undefined && `Saldo kas tunai per ${fDate(until + 'T12:00:00+08:00')}` },
    { tone: 'm', Icon: Hourglass, label: 'Total Piutang', value: data?.piutang, note: data && `${data.piutang_count} nota belum lunas` },
  ];
  return (
    <div className="stats">
      {cards.map(({ tone, Icon, label, value, note, locked }) => (
        <div className={`card summary ${tone}`} key={label}>
          <div className="summary-head"><i aria-hidden="true"><Icon size={20} /></i><span>{label}</span></div>
          {!data ? <div className="skeleton" style={{ height: 28 }} />
            : value === undefined ? <><b className="muted"><Lock size={18} aria-label="Terkunci" /></b><small>{locked}</small></>
            : <><b className={`mono ${value < 0 ? 'red' : ''}`}>{rp(value)}</b><small>{note}</small></>}
        </div>))}
    </div>
  );
}
