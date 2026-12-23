import { useState } from 'react';
import { useLiveQueue } from './Sync';
import { usePos } from '../App';
import { useData, useStatus, write } from '../lib/store';
import { Action, Badge, Field, LoadError, Modal, Money, ProofLink, Table, Tabs, toast } from '../components/ui';
import { ReceiptView } from '../components/Receipt';
import { PERIODS, amountOf, day, fDateTime, qty, range, rp, type Period } from '../lib/format';

export default function Sales() {
  const { pos } = usePos();
  const [period, setPeriod] = useState<Period>('Hari Ini');
  const [custom, setCustom] = useState({ from: day(), to: day() });
  const [f, setF] = useState({ q: '', status: '', method: '', cashier: '' });
  const [open, setOpen] = useState<string | null>(null);
  const [local, setLocal] = useState<any>(null);
  const { data, loading, error, reload } = useData<any[]>('sales', range(period, custom));
  const queue = useLiveQueue();
  const rows = (data ?? []).filter((s) => (!f.status || s.status === f.status) && (!f.method || s.method === f.method) && (!f.cashier || s.cashier === f.cashier) && (!f.q || `${s.number} ${s.customer}`.toLowerCase().includes(f.q.toLowerCase())));
  const live = rows.filter((s) => s.status !== 'Dibatalkan');
  const select = (key: keyof typeof f, label: string, options: string[]) => (
    <select className="input" aria-label={label} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })}><option value="">{label}: semua</option>{options.map((o) => <option key={o}>{o}</option>)}</select>);
  return (
    <div className="stack">
      <Tabs items={PERIODS} value={period} onChange={setPeriod} />
      {period === 'Khusus' && <div className="row"><input type="date" className="input" aria-label="Dari" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /><input type="date" className="input" aria-label="Sampai" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></div>}
      <div className="filters">
        <input className="input" placeholder="Cari nomor atau pelanggan…" aria-label="Cari" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        {select('status', 'Status', ['Lunas', 'Sebagian', 'Belum Dibayar', 'Dibatalkan', 'Diretur'])}
        {select('method', 'Metode', ['tunai', 'transfer', 'qris', 'gabungan', 'kredit'])}
        {pos.me.role !== 'cashier' && select('cashier', 'Kasir', [...new Set((data ?? []).map((s) => s.cashier))])}
      </div>
      {queue.length > 0 && <div className="card pad"><h2>Belum terkirim dari perangkat ini</h2>{queue.map((x) => <button type="button" className="sum linkrow" key={x.id} onClick={() => setLocal(x.receipt)}><span className="mono small">{x.receipt.number}</span><span className="mono">{rp(x.receipt.total)}</span><Badge value={x.status === 'review' ? 'Perlu Ditinjau' : 'Menunggu Sinkron'} /></button>)}</div>}
      <div className="stats mini">
        <div className="card stat y"><div className="stat-head">Omzet</div><b className="mono">{rp(live.reduce((s, x) => s + x.total - x.returned, 0))}</b></div>
        <div className="card stat c"><div className="stat-head">Transaksi</div><b className="mono">{live.length}</b></div>
        <div className="card stat m"><div className="stat-head">Piutang</div><b className="mono">{rp(live.reduce((s, x) => s + x.due, 0))}</b></div>
      </div>
      {!data && !loading ? <LoadError error={error} onRetry={reload} /> :
        <div className="card"><Table loading={!data} head={['Nomor', 'Waktu', 'Pelanggan', 'Kasir', 'Metode', 'Total', 'Status']}
          rows={rows.map((s) => ({ key: s.id, onClick: () => setOpen(s.id), cells: [<span className="mono small">{s.number}</span>, fDateTime(s.created_at), s.customer, s.cashier, s.method, <b className="mono">{rp(s.total)}</b>, <Badge value={s.status} />] }))} /></div>}
      {open && <Detail id={open} onClose={() => setOpen(null)} />}
      {local && <Modal wide title="Struk" onClose={() => setLocal(null)}><ReceiptView receipt={local} settings={pos.settings} /></Modal>}
    </div>
  );
}

export function Detail({ id, onClose }: { id: string; onClose: () => void }) {
  const { pos } = usePos();
  const { online } = useStatus();
  const { data: s, error, reload } = useData('sale', { id }, 0);
  const [mode, setMode] = useState<'view' | 'struk' | 'settle' | 'return' | 'void'>('view');
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState(0);
  const [account, setAccount] = useState(pos.accounts[0]?.id);
  const [ret, setRet] = useState<Record<string, { qty: number; restock: boolean }>>({});
  const [refund, setRefund] = useState<'uang' | 'piutang'>('uang');
  if (!s) return <Modal title="Detail Transaksi" onClose={onClose}>{error ? <LoadError error={error} onRetry={reload} /> : <div className="skeleton" style={{ height: 200 }} />}</Modal>;
  const owner = pos.me.role === 'owner';
  const done = (r: any) => { toast(r.pending ? 'Pengajuan dikirim ke Owner' : 'Tersimpan', r.pending ? 'warn' : 'ok'); setMode('view'); reload(); };
  const accountSelect = (label: string) => <Field label={label}><select className="input" value={account} onChange={(e) => setAccount(e.target.value)}>{pos.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>;
  return (
    <Modal wide title="Detail Transaksi" sub={`${s.number} · ${fDateTime(s.created_at)}`} onClose={onClose}>
      {mode === 'struk' ? <ReceiptView settings={pos.settings} receipt={{ ...s, items: s.items }} /> : <>
        <div className="between"><div><b>{s.customer}</b><div className="small muted">Kasir {s.cashier} · {s.method}</div></div><Badge value={s.status} /></div>
        <Table head={['Barang', 'Jumlah', 'Harga', 'Total']} rows={s.items.map((i: any) => ({ key: i.id, cells: [<>{i.name}{i.returned_qty > 0 && <Badge tone="pink" value={`retur ${qty(i.returned_qty)}`} />}</>, amountOf(i.qty, i.unit_name), <span className="mono">{rp(i.price)}</span>, <span className="mono">{rp(i.line_total)}</span>] }))} />
        {[['Subtotal', s.subtotal], ['Diskon', s.discount], ['Total', s.total], ['Nilai retur', s.returned], ['Dibayar', s.paid], ['Sisa tagihan', s.due]].map(([k, v]) => <div className="sum" key={k as string}><span className="muted">{k}</span><b className="mono">{rp(v as number)}</b></div>)}
        {s.payments.length > 0 && <><h3>Riwayat pembayaran</h3>{s.payments.map((p: any, i: number) => <div className="sum" key={i}><span>{fDateTime(p.created_at)} · {p.method}</span><span><b className="mono">{rp(p.amount)}</b> {p.proof_path && <ProofLink path={p.proof_path} />}</span></div>)}</>}
        {mode === 'view' && <div className="row wrap">
          <button type="button" className="btn" onClick={() => setMode('struk')}>Cetak / Bagikan Struk</button>
          {s.due > 0 && <button type="button" className="btn primary" disabled={!online} onClick={() => { setAmount(s.due); setMode('settle'); }}>Terima Pelunasan</button>}
          {s.status !== 'Dibatalkan' && <button type="button" className="btn" disabled={!online} onClick={() => setMode('return')}>{owner ? 'Retur' : 'Ajukan Retur'}</button>}
          {s.status !== 'Dibatalkan' && s.status !== 'Diretur' && <button type="button" className="btn danger" disabled={!online} onClick={() => setMode('void')}>{owner ? 'Batalkan' : 'Ajukan Pembatalan'}</button>}
          {!online && <small className="muted">Pelunasan, retur, dan pembatalan membutuhkan internet.</small>}
        </div>}
        {mode === 'settle' && <div className="formbox"><h3>Pelunasan piutang</h3><Field label="Nominal"><Money value={amount} onChange={setAmount} /></Field>{accountSelect('Masuk ke akun')}
          <div className="row"><button type="button" className="btn" onClick={() => setMode('view')}>Batal</button>
            <Action run={async () => { const t = pos.accounts.find((a) => a.id === account)!.type; done(await write('settle', { kind: 'piutang', ref_id: s.id, amount, account_id: account, method: t === 'cash' ? 'tunai' : t === 'qris' ? 'qris' : 'transfer' })); }}>Simpan Pelunasan</Action></div></div>}
        {mode === 'return' && <div className="formbox"><h3>Retur barang</h3>
          {s.items.filter((i: any) => i.qty > i.returned_qty).map((i: any) => { const v = ret[i.id] ?? { qty: 0, restock: true }; return (
            <div className="retline" key={i.id}><span>{i.name} <small className="muted">maks. {qty(i.qty - i.returned_qty)} {i.unit_name}</small></span>
              <input className="input mono" type="number" min="0" max={i.qty - i.returned_qty} step="any" aria-label={`Jumlah retur ${i.name}`} value={v.qty || ''} onChange={(e) => setRet({ ...ret, [i.id]: { ...v, qty: Number(e.target.value) } })} />
              <label className="check"><input type="checkbox" checked={!v.restock} onChange={(e) => setRet({ ...ret, [i.id]: { ...v, restock: !e.target.checked } })} /> Rusak</label></div>); })}
          <div className="seg wide"><button type="button" className={refund === 'uang' ? 'on' : ''} onClick={() => setRefund('uang')}>Kembalikan uang</button><button type="button" className={refund === 'piutang' ? 'on' : ''} onClick={() => setRefund('piutang')}>Kurangi piutang</button></div>
          {accountSelect('Akun pengembalian (bila ada uang keluar)')}
          <Field label="Alasan"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="row"><button type="button" className="btn" onClick={() => setMode('view')}>Batal</button>
            <Action disabled={!reason.trim() || !Object.values(ret).some((x) => x.qty > 0)} run={async () => done(await write('return', { sale_id: s.id, mode: refund, account_id: account, reason, lines: Object.entries(ret).filter(([, v]) => v.qty > 0).map(([item_id, v]) => ({ item_id, ...v })) }))}>{owner ? 'Simpan Retur' : 'Ajukan Retur'}</Action></div></div>}
        {mode === 'void' && <div className="formbox"><h3>Pembatalan</h3><p className="muted">Stok, pembayaran, kas, dan piutang akan dibalik. Transaksi asli tetap terlihat.</p>
          <Field label="Alasan"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="row"><button type="button" className="btn" onClick={() => setMode('view')}>Kembali</button>
            <Action className="btn danger" disabled={!reason.trim()} run={async () => done(await write('void', { sale_id: s.id, reason }))}>{owner ? 'Batalkan Transaksi' : 'Ajukan Pembatalan'}</Action></div></div>}
      </>}
    </Modal>
  );
}
