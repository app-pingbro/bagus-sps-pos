import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ShieldAlert, Send } from 'lucide-react';
import { usePos } from '../../App';
import { Modal, Field, Money, FilePick, toast } from '../../components/ui';
import { approvalReasons, lineTotal, totals, unitOf } from '../../lib/cart';
import { rp } from '../../lib/format';
import { compress } from '../../lib/image';
import { queueSale, saveFile, sync, write } from '../../lib/store';
import { backend } from '../../lib/backend';
import type { Payment, Receipt, SaleInput } from '../../lib/types';
import type { Cart } from './cartState';
import { nextNumber } from './saleNumber';

export function PayModal({ cart, online, onClose, onDone }: { cart: Cart; online: boolean; onClose: () => void; onDone: (r: Receipt) => void }) {
  const { pos, deviceCode } = usePos();
  const t = totals(cart.lines, cart.discount);
  const customer = pos.customers.find((c) => c.id === cart.customer);
  const [method, setMethod] = useState<'Tunai' | 'Transfer' | 'QRIS' | 'Gabungan'>('Tunai');
  const [kind, setKind] = useState<'Lunas' | 'DP / Sebagian' | 'Kredit'>('Lunas');
  const [amount, setAmount] = useState(t.total);
  const [split, setSplit] = useState({ tunai: 0, transfer: 0, qris: 0 });
  const [proof, setProof] = useState<{ id: string; name: string }>();
  const cartKey = JSON.stringify(cart);
  const [approval, setApprovalState] = useState<{ id: string; snapshot: SaleInput } | null>(() => {
    try { const v = JSON.parse(sessionStorage.getItem('approval') ?? 'null'); return v?.cartKey === cartKey ? v : null; } catch { return null; }
  });
  const setApproval = (v: { id: string; snapshot: SaleInput } | null) => { if (v) sessionStorage.setItem('approval', JSON.stringify({ ...v, cartKey })); else sessionStorage.removeItem('approval'); setApprovalState(v); };
  const [reason, setReason] = useState('');
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);

  const banks = pos.accounts.filter((a) => a.type === 'bank');
  const [bankId, setBank] = useState(banks[0]?.id);
  const acc = (m: 'tunai' | 'transfer' | 'qris') => m === 'transfer' ? bankId! : pos.accounts.find((a) => a.type === (m === 'qris' ? 'qris' : 'cash'))!.id;

  const tendered = kind === 'Kredit' ? 0 : method === 'Gabungan' ? split.tunai + split.transfer + split.qris : kind === 'Lunas' && method !== 'Tunai' ? t.total : amount;
  const paid = Math.min(tendered, t.total);
  const change = tendered - paid;
  const needReasons = pos.me.role === 'owner' ? [] : approvalReasons(cart.lines, t.discount, paid, pos.settings);
  const problem =
    kind === 'Lunas' && paid < t.total ? `Kurang ${rp(t.total - paid)}` :
    kind === 'DP / Sebagian' && (paid <= 0 || paid >= t.total) ? 'DP harus lebih dari Rp0 dan kurang dari total' :
    paid < t.total && !customer ? 'DP dan kredit wajib memilih pelanggan terdaftar' :
    method === 'Gabungan' && change > split.tunai ? 'Kembalian hanya bisa dari uang tunai' : '';

  const build = async (): Promise<SaleInput> => {
    const payments: Payment[] = [];
    const push = (m: Payment['method'], v: number) => v > 0 && payments.push({ method: m, account_id: acc(m), amount: v, proof_file: m === 'transfer' ? proof?.id : undefined });
    if (method === 'Gabungan') { push('tunai', split.tunai - change); push('transfer', split.transfer); push('qris', split.qris); }
    else push(method.toLowerCase() as Payment['method'], paid);
    return { id: crypto.randomUUID(), number: await nextNumber(deviceCode), device_code: deviceCode, created_at: new Date().toISOString(), customer_id: cart.customer, price_type: cart.type,
      items: cart.lines.map((l) => ({ unit_id: l.unit_id, qty: l.qty, price: l.price })), discount: t.discount, note: cart.note, payments, tendered: kind === 'Kredit' ? 0 : tendered, method: kind === 'Kredit' ? 'kredit' : method.toLowerCase() };
  };

  const finish = async (sale: SaleInput) => {
    const paid = sale.payments.reduce((s, p) => s + p.amount, 0);
    const change = Math.max(sale.tendered - paid, 0);
    const receipt: Receipt = {
      number: sale.number, created_at: sale.created_at, cashier: pos.me.name, customer: customer?.name ?? 'Pelanggan Umum', phone: customer?.phone,
      items: cart.lines.map((l) => { const f = unitOf(pos.products, l.unit_id)!; return { name: f.p.name, unit_name: f.u.name, qty: l.qty, price: l.price, line_total: lineTotal(l) }; }),
      subtotal: t.subtotal, discount: t.discount, total: t.total, paid, tendered: sale.tendered, change, due: t.total - paid, method: sale.method,
    };
    await queueSale(sale, receipt);
    sessionStorage.removeItem('approval');
    onDone(receipt);
  };

  const submit = async () => {
    if (locked.current) return;
    locked.current = true; setBusy(true);
    try {
      const sale = await build();
      if (needReasons.length) {
        const r = await write('sale_approval', { sale, reason });
        setApproval({ id: r.approval_id, snapshot: sale });
        locked.current = false; setBusy(false);
      } else await finish(sale);
    } catch (e: any) { toast(e.message, 'error'); locked.current = false; setBusy(false); }
  };

  // menunggu keputusan Owner
  useEffect(() => {
    if (!approval) return;
    let done = false;
    const timer = setInterval(async () => {
      if (done || document.visibilityState !== 'visible') return;
      const r = await (await backend()).read('approval', { id: approval.id }).catch(() => null);
      if (done || !r) return;
      if (r.status === 'approved') { done = true; toast('Disetujui Owner'); await finish({ ...approval.snapshot, approval_id: approval.id }); sync(); }
      if (r.status === 'rejected') { done = true; setApproval(null); toast(`Ditolak Owner${r.note ? ': ' + r.note : ''}`, 'error'); }
    }, 4000);
    return () => { done = true; clearInterval(timer); };
  }, [approval]);

  const offlineBlock = needReasons.length > 0 && !online;
  return (
    <Modal title="Pembayaran Transaksi" sub={customer?.name ?? 'Pelanggan Umum'} onClose={onClose} footer={<>
      <button type="button" className="btn" onClick={onClose}>Batal</button>
      {approval ? <><span className="muted">Menunggu persetujuan Owner…</span><button type="button" className="btn" onClick={() => { setApproval(null); locked.current = false; setBusy(false); }}>Ubah Pembayaran</button></> :
        <button type="button" className="btn primary lg" disabled={!!problem || offlineBlock || busy} onClick={submit}>
          {needReasons.length ? <><Send size={18} /> Ajukan Persetujuan</> : 'Selesaikan Transaksi'}</button>}
    </>}>
      <div className="totalbox"><div><span>Total Tagihan</span><b className="mono">{rp(t.total)}</b></div>
        <div><span>Minimal DP ({pos.settings.min_dp_pct}%)</span><b className="mono sm">{rp(Math.ceil((t.total * pos.settings.min_dp_pct) / 100))}</b></div></div>
      {approval && <div className="alert amber"><ShieldAlert size={18} /><span>Pengajuan sudah dikirim. Transaksi selesai otomatis setelah Owner menyetujui. Jendela ini boleh ditutup, lalu dibuka lagi tanpa mengubah keranjang.</span></div>}
      <fieldset disabled={!!approval}>
        <div className="field"><span>Jenis Pembayaran</span><div className="seg wide">{(['Lunas', 'DP / Sebagian', 'Kredit'] as const).map((v) =>
          <button type="button" key={v} className={kind === v ? 'on' : ''} onClick={() => { setKind(v); setAmount(v === 'Lunas' ? t.total : v === 'Kredit' ? 0 : Math.ceil((t.total * pos.settings.min_dp_pct) / 100)); }}>{v}</button>)}</div></div>
        {kind !== 'Kredit' && <>
          <div className="field"><span>Metode Pembayaran</span><div className="seg wide">{(['Tunai', 'Transfer', 'QRIS', 'Gabungan'] as const).map((v) =>
            <button type="button" key={v} className={method === v ? 'on' : ''} onClick={() => setMethod(v)}>{v}</button>)}</div></div>
          {method === 'Gabungan' ? <div className="three">
            {(['tunai', 'transfer', 'qris'] as const).map((m) => <Field key={m} label={m === 'qris' ? 'QRIS' : m[0].toUpperCase() + m.slice(1)}><Money value={split[m]} onChange={(v) => setSplit({ ...split, [m]: v })} /></Field>)}
          </div> : (method === 'Tunai' || kind !== 'Lunas') && <>
            <Field label={`Nominal Dibayar${kind !== 'Lunas' && t.total ? ` (${((paid * 100) / t.total).toLocaleString('id-ID', { maximumFractionDigits: 1 })}% dari total)` : ''}`}><Money big value={amount} onChange={setAmount} /></Field>
            <div className="quick"><button type="button" onClick={() => setAmount(t.total)}>Uang Pas</button>{[20000, 50000, 100000, 200000, 500000].map((v) => <button type="button" key={v} onClick={() => setAmount(v)}>{rp(v)}</button>)}</div>
          </>}
          {(method === 'Transfer' || split.transfer > 0) && <>
            {banks.length > 1 && <Field label="Rekening tujuan"><select className="input" value={bankId} onChange={(e) => setBank(e.target.value)}>{banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>}
            <FilePick label="Unggah Bukti Transfer" hint="JPG atau PNG, otomatis dikompres" name={proof?.name} onPick={async (f) => { try { setProof({ id: await saveFile(await compress(f)), name: f.name }); } catch (e: any) { toast(e.message, 'error'); } }} />
          </>}
        </>}
      </fieldset>
      {change > 0 && <div className="sum total"><span>Kembalian</span><b className="mono">{rp(change)}</b></div>}
      {paid < t.total && !problem && <div className="sum"><span className="muted">Sisa dicatat sebagai piutang</span><b className="mono">{rp(t.total - paid)}</b></div>}
      {problem && <div className="alert red" role="alert"><AlertTriangle size={16} /><span>{problem}</span></div>}
      {needReasons.length > 0 && !approval && <div className="alert amber"><ShieldAlert size={18} /><div><b>Perlu persetujuan Owner</b>{needReasons.map((r) => <div key={r}>{r}</div>)}
        {offlineBlock && <div><b>Tidak tersedia saat offline.</b></div>}</div></div>}
      {needReasons.length > 0 && !approval && online && <Field label="Alasan pengajuan"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
    </Modal>
  );
}
