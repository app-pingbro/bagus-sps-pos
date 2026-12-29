import { wa } from '../wa/api';
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { ReceiptText, Store, UserRound, CreditCard, Clock, CircleCheck, CircleX, Undo2, Package, Layers, Printer, ChevronDown, Trash2, MessageCircle } from 'lucide-react';
import { usePos } from '../../App';
import { useData, useStatus, write } from '../../lib/store';
import { Action, Badge, Field, LoadError, Modal, Money, ProofLink, toast } from '../../components/ui';
import { ReceiptView, receiptActions } from '../../components/Receipt';
import { amountOf, fDate, fDateTime, fTime, qty, rp } from '../../lib/format';
import { Thumb } from '../pos/Thumb';

const STATUS: Record<string, [ComponentType<{ size?: number }>, string]> = {
  Lunas: [CircleCheck, 'green'], Sebagian: [Clock, 'cyan'], 'Belum Dibayar': [Clock, 'amber'], Dibatalkan: [CircleX, 'red'], Diretur: [Undo2, 'pink'],
};

export type DetailMode = 'view' | 'struk' | 'settle' | 'return' | 'void';

export function Detail({ id, onClose, start = 'view' }: { id: string; onClose: () => void; start?: DetailMode }) {
  const { pos } = usePos();
  const { online } = useStatus();
  const { data: s, error, reload } = useData('sale', { id }, 0);
  const [mode, setMode] = useState<DetailMode>(start);
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState(0);
  const [account, setAccount] = useState(pos.accounts[0]?.id);
  const [ret, setRet] = useState<Record<string, { qty: number; restock: boolean }>>({});
  const [refund, setRefund] = useState<'uang' | 'piutang'>('uang');
  const [menu, setMenu] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  useEffect(() => { if (mode !== 'view') form.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [mode, !!s]);
  // dibuka langsung dari ikon "Terima Pembayaran": isi nominal dengan sisa tagihan
  const due = s?.due;
  useEffect(() => { if (start === 'settle' && due) setAmount(due); }, [due]);
  if (!s) return <Modal title="Detail Transaksi" onClose={onClose}>{error ? <LoadError error={error} onRetry={reload} /> : <div className="skeleton" style={{ height: 200 }} />}</Modal>;
  const owner = pos.me.role === 'owner';
  // sama dengan aturan server: Kasir hanya boleh pelunasan, retur, batal, dan kirim invoice untuk transaksinya sendiri
  const mine = pos.me.role !== 'cashier' || s.cashier_id === pos.me.id;
  const done = (r: any) => { toast(r.pending ? 'Pengajuan dikirim ke Owner' : 'Tersimpan', r.pending ? 'warn' : 'ok'); setMode('view'); reload(); };
  const accountSelect = (label: string) => <Field label={label}><select className="input" value={account} onChange={(e) => setAccount(e.target.value)}>{pos.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>;
  const [StatusIcon, tone] = STATUS[s.status] ?? STATUS['Belum Dibayar'];
  const pct = s.subtotal ? (s.discount * 100) / s.subtotal : 0;
  const actions = receiptActions({ ...s, items: s.items }, pos.settings);
  const product = (name: string) => pos.products.find((p) => p.name === name);
  return (
    <Modal wide className="detail" title="Detail Transaksi" icon={<ReceiptText size={24} />} sub={<>{s.number} <span aria-hidden="true">•</span> {fDate(s.created_at)}, {fTime(s.created_at)}</>} onClose={onClose}>
      {mode === 'struk' ? <ReceiptView settings={pos.settings} receipt={{ ...s, items: s.items }} /> : <>
        <div className="detail-info">
          <span className="tile" aria-hidden="true"><Store size={28} /></span>
          <div><h3>{s.customer}</h3>
            <div className="detail-meta"><span><UserRound size={16} /> Kasir: {s.cashier}</span><span><CreditCard size={16} /> Metode: <span className="cap">{s.method}</span></span></div></div>
          <span className={`status-chip ${tone}`}><StatusIcon size={18} /> {s.status}</span>
        </div>
        <div className="detail-grid">
          <section className="panel">
            <h3><Package size={20} /> Rincian Barang</h3>
            <table className="items">
              <thead><tr><th>Barang</th><th>Jumlah</th><th>Harga</th><th>Total</th></tr></thead>
              <tbody>{s.items.map((i: any) => { const p = product(i.name); return (
                <tr key={i.id}>
                  <td><span className="item-name"><span className="item-thumb">{p ? <Thumb p={p} category={pos.categories.find((c) => c.id === p.category_id)?.name ?? ''} /> : <Package size={22} />}</span>
                    <span>{i.name}{i.returned_qty > 0 && <> <Badge tone="pink" value={`retur ${qty(i.returned_qty)}`} /></>}</span></span></td>
                  <td data-label="Jumlah">{amountOf(i.qty, i.unit_name)}</td>
                  <td data-label="Harga" className="mono">{rp(i.price)}</td>
                  <td data-label="Total" className="mono"><b>{rp(i.line_total)}</b></td>
                </tr>); })}</tbody>
            </table>
            {s.payments.length > 0 && <><h4>Riwayat Pembayaran</h4>{s.payments.map((p: any, i: number) => <div className="sum" key={i}><span className="small">{fDateTime(p.created_at)} · <span className="cap">{p.method}</span></span><span><b className="mono">{rp(p.amount)}</b> {p.proof_path && (pos.me.role !== 'cashier' || p.proof_path.startsWith(`${pos.me.id}/`) ? <ProofLink path={p.proof_path} /> : <small className="muted">bukti: Owner/Admin</small>)}</span></div>)}</>}
          </section>
          <section className="panel pay">
            <h3><Layers size={20} /> Ringkasan Pembayaran</h3>
            <div className="sum"><span>Subtotal</span><span className="mono">{rp(s.subtotal)}</span></div>
            <div className="sum"><span>Diskon <span className="badge green">{pct.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%</span></span><span className="mono">{rp(s.discount)}</span></div>
            <div className="hl total-hl"><span>Total Transaksi</span><b className="mono">{rp(s.total)}</b></div>
            <div className="sum"><span>Nilai Retur</span><span className="mono">{rp(s.returned)}</span></div>
            <div className="sum"><span>Total Dibayar</span><span className="mono">{rp(s.paid)}</span></div>
            <div className={`hl ${s.due > 0 ? 'due-hl' : 'paid-hl'}`}><span>Sisa Tagihan</span><b className="mono">{rp(s.due)}</b></div>
            {(s.approved_by || Number(s.dp_pct) < 100) && <div className="sum"><span>Persetujuan Owner</span>
              {s.approved_by ? <Badge tone="green" value={`Disetujui ${s.approved_by}`} /> : s.owner_handled ? <Badge tone="cyan" value="Diproses Owner" /> : <Badge tone="gray" value="Tanpa persetujuan" />}</div>}
          </section>
        </div>
        {mode === 'view' && <div className="detail-actions">
          <div className="split-btn">
            <button type="button" className="btn lg" onClick={() => setMode('struk')}><Printer size={18} /> Cetak / Bagikan Struk</button>
            <button type="button" className="btn lg icon" aria-label="Pilihan struk lainnya" aria-expanded={menu} onClick={() => setMenu(!menu)}><ChevronDown size={18} /></button>
            {menu && <div className="split-menu card">
              {([['Lihat & Cetak Struk', () => setMode('struk')], ['Salin Gambar', actions.copy], ['Unduh Gambar', actions.png], ['Unduh PDF', actions.pdf], ['Bagikan WhatsApp', actions.wa]] as const).map(([label, run]) =>
                <button type="button" key={label} onClick={() => { setMenu(false); run(); }}>{label}</button>)}
            </div>}
          </div>
          {mine && s.phone && s.status !== 'Dibatalkan' && <Action className="btn lg" disabled={!online} run={async () => { await wa('send_invoice', { sale_id: s.id }); toast('Invoice masuk antrean WhatsApp'); }}><MessageCircle size={18} /> Kirim Invoice WA</Action>}
          {mine && s.due > 0 && <button type="button" className="btn lg primary" disabled={!online} onClick={() => { setAmount(s.due); setMode('settle'); }}><CircleCheck size={18} /> Terima Pelunasan</button>}
          {mine && s.status !== 'Dibatalkan' && <button type="button" className="btn lg" disabled={!online} onClick={() => setMode('return')}><Undo2 size={18} /> {owner ? 'Retur' : 'Ajukan Retur'}</button>}
          {mine && s.status !== 'Dibatalkan' && s.status !== 'Diretur' && <button type="button" className="btn lg danger" disabled={!online} onClick={() => setMode('void')}><Trash2 size={18} /> {owner ? 'Batalkan' : 'Ajukan Pembatalan'}</button>}
          {!mine && <small className="muted">Transaksi dibuat {s.cashier}. Pelunasan, retur, dan pembatalan dilakukan oleh pembuatnya, Admin, atau Owner.</small>}
          {!online && <small className="muted">Pelunasan, retur, dan pembatalan membutuhkan internet.</small>}
        </div>}
        <div ref={form}>
        {mine && mode === 'settle' && <div className="formbox"><h3>Pelunasan piutang</h3><Field label="Nominal"><Money value={amount} onChange={setAmount} /></Field>{accountSelect('Masuk ke akun')}
          <div className="row"><button type="button" className="btn" onClick={() => setMode('view')}>Batal</button>
            <Action run={async () => { const t = pos.accounts.find((a) => a.id === account)!.type; done(await write('settle', { kind: 'piutang', ref_id: s.id, amount, account_id: account, method: t === 'cash' ? 'tunai' : t === 'qris' ? 'qris' : 'transfer' })); }}>Simpan Pelunasan</Action></div></div>}
        {mine && mode === 'return' && <div className="formbox"><h3>Retur barang</h3>
          {s.items.filter((i: any) => i.qty > i.returned_qty).map((i: any) => { const v = ret[i.id] ?? { qty: 0, restock: true }; return (
            <div className="retline" key={i.id}><span>{i.name} <small className="muted">maks. {qty(i.qty - i.returned_qty)} {i.unit_name}</small></span>
              <input className="input mono" type="number" min="0" max={i.qty - i.returned_qty} step="any" aria-label={`Jumlah retur ${i.name}`} value={v.qty || ''} onChange={(e) => setRet({ ...ret, [i.id]: { ...v, qty: Number(e.target.value) } })} />
              <label className="check"><input type="checkbox" checked={!v.restock} onChange={(e) => setRet({ ...ret, [i.id]: { ...v, restock: !e.target.checked } })} /> Rusak</label></div>); })}
          <div className="seg wide"><button type="button" className={refund === 'uang' ? 'on' : ''} onClick={() => setRefund('uang')}>Kembalikan uang</button><button type="button" className={refund === 'piutang' ? 'on' : ''} onClick={() => setRefund('piutang')}>Kurangi piutang</button></div>
          {accountSelect('Akun pengembalian (bila ada uang keluar)')}
          <Field label="Alasan"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="row"><button type="button" className="btn" onClick={() => setMode('view')}>Batal</button>
            <Action disabled={!reason.trim() || !Object.values(ret).some((x) => x.qty > 0)} run={async () => done(await write('return', { sale_id: s.id, mode: refund, account_id: account, reason, lines: Object.entries(ret).filter(([, v]) => v.qty > 0).map(([item_id, v]) => ({ item_id, ...v })) }))}>{owner ? 'Simpan Retur' : 'Ajukan Retur'}</Action></div></div>}
        {mine && mode === 'void' && <div className="formbox"><h3>Pembatalan</h3><p className="muted">Stok, pembayaran, kas, dan piutang akan dibalik. Transaksi asli tetap terlihat.</p>
          <Field label="Alasan"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="row"><button type="button" className="btn" onClick={() => setMode('view')}>Kembali</button>
            <Action className="btn danger" disabled={!reason.trim()} run={async () => done(await write('void', { sale_id: s.id, reason }))}>{owner ? 'Batalkan Transaksi' : 'Ajukan Pembatalan'}</Action></div></div>}
        </div>
      </>}
    </Modal>
  );
}
