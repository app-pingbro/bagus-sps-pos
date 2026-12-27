import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, ScanBarcode, Trash2, Plus, Minus, User, AlertTriangle, CreditCard, ChevronUp, X } from 'lucide-react';
import { usePos } from '../App';
import { Field, Money, toast } from '../components/ui';
import { ReceiptView } from '../components/Receipt';
import { lineTotal, priceOf, stockShort, totals, unitOf } from '../lib/cart';
import { amountOf, qty, rp } from '../lib/format';
import { useStatus } from '../lib/store';
import type { CartLine, Product, Receipt } from '../lib/types';
import { EMPTY, type Cart, type PickedCustomer } from '../features/pos/cartState';
import { CardMedia } from '../features/pos/CardMedia';
import { UnlimitedBadge } from '../features/pos/UnlimitedBadge';
import { CategoryBar } from '../features/pos/CategoryBar';
import { CustomerModal } from '../features/pos/CustomerModal';
import { Scanner } from '../features/pos/Scanner';
import { PayModal } from '../features/pos/PayModal';
import { VariantPicker } from '../features/pos/VariantPicker';
import { groupName, pcsSize, toPcs } from '../lib/stock';

export default function Pos() {
  const { pos } = usePos();
  const { online } = useStatus();
  const [cart, setCartState] = useState<Cart>(() => { try { return { ...EMPTY, ...JSON.parse(sessionStorage.getItem('cart') ?? '{}') }; } catch { return EMPTY; } });
  const setCart = (f: (c: Cart) => Cart) => setCartState((c) => { const n = f(c); sessionStorage.setItem('cart', JSON.stringify(n)); return n; });
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [sheet, setSheet] = useState(false);
  const [modal, setModal] = useState<'pay' | 'customer' | 'checkout-customer' | 'scan' | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);

  const catName = (id: string | null) => pos.categories.find((c) => c.id === id)?.name ?? '';
  // hanya kategori yang punya produk aktif; kategori kosong tidak ditampilkan di kasir
  const categories = useMemo(() => pos.categories.filter((c) => pos.products.some((p) => p.active && !p.archived && p.category_id === c.id)), [pos]);
  useEffect(() => { if (cat && !categories.some((c) => c.id === cat)) setCat(''); }, [categories, cat]);
  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return pos.products.filter((p) => p.active && (!cat || p.category_id === cat) && (!n || `${p.name} ${p.sku} ${p.barcode ?? ''} ${catName(p.category_id)}`.toLowerCase().includes(n)));
  }, [pos, q, cat]);
  // varian satu produk tampil sebagai satu kartu
  const cards = useMemo(() => {
    const seen = new Set<string>();
    return list.flatMap((p): { p: Product; variants: Product[] | null }[] => {
      if (!p.group_id) return [{ p, variants: null }];
      if (seen.has(p.group_id)) return [];
      seen.add(p.group_id);
      return [{ p, variants: pos.products.filter((x) => x.active && x.group_id === p.group_id) }];
    });
  }, [list, pos]);
  const picked = picking ? pos.products.filter((x) => x.active && x.group_id === picking) : [];
  const customer = pos.customers.find((c) => c.id === cart.customer) ?? (cart.picked && cart.picked.id === cart.customer ? cart.picked : null);
  const t = totals(cart.lines, cart.discount);
  const short = stockShort(cart.lines, pos.products);
  const inCart = (pid: string) => cart.lines.filter((l) => l.product_id === pid).reduce((s, l) => s + l.qty, 0);
  const count = cart.lines.reduce((s, l) => s + l.qty, 0);

  const add = (p: Product) => {
    const u = p.units[0];
    if (!u) return toast('Produk belum punya satuan jual', 'error');
    setCart((c) => {
      const i = c.lines.findIndex((l) => l.unit_id === u.id && !l.manual);
      const lines = i >= 0 ? c.lines.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l)) : [...c.lines, { product_id: p.id, unit_id: u.id, qty: 1, price: priceOf(u, c.type) }];
      return { ...c, lines };
    });
  };
  const patch = (i: number, v: Partial<CartLine>) => setCart((c) => ({ ...c, lines: c.lines.map((l, j) => (j === i ? { ...l, ...v } : l)) }));
  const reprice = (lines: CartLine[], type: Cart['type']) => lines.map((l) => { const f = unitOf(pos.products, l.unit_id); return f && !l.manual ? { ...l, price: priceOf(f.u, type) } : l; });
  const setType = (type: Cart['type']) => setCart((c) => ({ ...c, type, lines: reprice(c.lines, type) }));
  const scanned = (code: string) => {
    const p = pos.products.find((x) => x.active && (x.barcode === code || x.sku.toLowerCase() === code.toLowerCase()));
    if (p) { add(p); setQ(''); toast(`${p.name} ditambahkan`); } else setQ(code);
    return !!p;
  };

  const pickCustomer = (c: PickedCustomer, type: Cart['type'] | undefined, thenPay: boolean) => {
    setCart((old) => {
      const next = type ?? old.type;
      return { ...old, customer: c.id, picked: c, type: next, lines: reprice(old.lines, next) };
    });
    if (type && type !== cart.type) toast(`Harga disesuaikan ke ${type} sesuai data pelanggan`, 'warn');
    setModal(thenPay ? 'pay' : null);
  };

  if (receipt) return <ReceiptView receipt={receipt} settings={pos.settings} onNew={() => { setReceipt(null); setTimeout(() => search.current?.focus(), 0); }} />;

  return (
    <div className="pos">
      <section className="catalog">
        <div className="row">
          <div className="search"><Search size={18} />
            <input ref={search} className="input" placeholder="Cari nama produk, SKU, atau scan barcode…" aria-label="Cari produk" value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && q.trim() && !scanned(q.trim()) && cards.length === 1) { const c = cards[0]; if (c.variants) setPicking(c.p.group_id!); else { add(c.p); setQ(''); } } }} /></div>
          <button type="button" className="btn" onClick={() => setModal('scan')}><ScanBarcode size={18} /> <span className="hide-sm">Scan</span></button>
        </div>
        <CategoryBar items={categories} value={cat} onChange={setCat} />
        {!list.length && <div className="empty">Tidak ada produk yang cocok.</div>}
        <div className="grid-products">
          {cards.slice(0, 120).map(({ p, variants }) => {
            const all = variants ?? [p], u = p.units[0];
            const n = all.reduce((sum, x) => sum + inCart(x.id), 0), stock = Number(p.stock);
            const limited = all.filter((x) => !x.unlimited), endless = limited.length < all.length;
            const state = !endless && limited.every((x) => Number(x.stock) <= 0) ? 'out' : limited.some((x) => Number(x.stock) <= x.min_stock) ? 'low' : '';
            const prices = all.map((x) => (x.units[0] ? priceOf(x.units[0], cart.type) : 0));
            const name = variants ? groupName(p) : p.name;
            return (
              <button type="button" key={p.id} className={`product ${n ? 'picked' : ''} ${state}`} onClick={() => (variants ? setPicking(p.group_id!) : add(p))}>
                <CardMedia path={p.image_path} name={name}>
                  {n > 0 && <span className="count">{qty(n)}</span>}
                  {state && <span className={`badge ${state === 'out' ? 'red' : 'amber'} tag`}>{state === 'out' ? 'Stok habis' : 'Stok menipis'}</span>}
                  {!limited.length && <UnlimitedBadge className="tag" />}</CardMedia>
                <span className="mono small muted">{variants ? `${variants.length} varian` : p.sku}</span>
                <div className="price mono">{!u ? '—' : variants && Math.min(...prices) !== Math.max(...prices) ? `Mulai ${rp(Math.min(...prices))}` : rp(prices[0])}</div>
                <span className="mono small stock">Stok: {endless ? 'Tak terbatas' : variants ? `${qty(variants.reduce((sum, x) => sum + Math.max(toPcs(x.stock, pcsSize(x)), 0), 0))} pcs` : u ? amountOf(stock / u.factor, u.name) : qty(stock)}</span>
              </button>);
          })}
        </div>
      </section>

      <aside className={`cart card ${sheet ? 'open' : ''}`} aria-label="Keranjang belanja">
        <header>
          <div><h2>Keranjang Belanja</h2><div className="small muted">{count ? `${qty(count)} item` : 'Kosong'}</div></div>
          <div className="seg">{(['eceran', 'grosir'] as const).map((v) => <button type="button" key={v} className={cart.type === v ? 'on' : ''} onClick={() => setType(v)}>{v === 'eceran' ? 'Eceran' : 'Grosir'}</button>)}</div>
          <button type="button" className="btn icon sheet-close" aria-label="Tutup keranjang" onClick={() => setSheet(false)}><X size={18} /></button>
        </header>
        <div className="cart-customer"><User size={16} /><b>{customer?.name ?? 'Belum dipilih'}</b><button type="button" className="btn link-btn" onClick={() => setModal('customer')}>Pilih / Tambah</button></div>
        <div className="cart-lines">
          {short.map((s) => <div key={s.p.id} className="alert amber"><AlertTriangle size={16} /><span>{s.p.name} melebihi stok. Transaksi tetap bisa dilanjutkan; stok menjadi {qty(s.after)} {s.p.base_unit}.</span></div>)}
          {!cart.lines.length && <div className="empty">Ketuk produk untuk menambah.</div>}
          {cart.lines.map((l, i) => {
            const f = unitOf(pos.products, l.unit_id);
            if (!f) return null;
            return (
              <div className="line" key={`${l.unit_id}-${i}`}>
                <div className="line-head"><div><b>{f.p.name}</b>
                  <div className="mono small muted">{l.manual && <span className="badge amber">Manual</span>} {rp(l.price)} / {f.u.name}</div></div>
                  <button type="button" className="btn icon ghost" aria-label={`Hapus ${f.p.name}`} onClick={() => setCart((c) => ({ ...c, lines: c.lines.filter((_, j) => j !== i) }))}><Trash2 size={16} /></button></div>
                <div className="line-ctl">
                  <select className="input unit" aria-label="Satuan" value={l.unit_id} onChange={(e) => { const u = f.p.units.find((x) => x.id === e.target.value)!; patch(i, { unit_id: u.id, price: priceOf(u, cart.type), manual: false }); }}>
                    {f.p.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
                  <div className="stepper">
                    <button type="button" className="btn icon" aria-label="Kurangi" onClick={() => patch(i, { qty: Math.max(1, l.qty - 1) })}><Minus size={16} /></button>
                    <input className="input mono" aria-label="Jumlah" inputMode="decimal" type="number" min="0" step="any" value={l.qty || ''} onChange={(e) => patch(i, { qty: Math.max(0, Number(e.target.value)) })} onBlur={() => !l.qty && patch(i, { qty: 1 })} />
                    <button type="button" className="btn icon" aria-label="Tambah" onClick={() => patch(i, { qty: l.qty + 1 })}><Plus size={16} /></button>
                  </div>
                  <button type="button" className="amount mono" title="Ubah harga satuan" onClick={() => {
                    const v = window.prompt(`Harga satuan ${f.p.name} (${f.u.name}). Harga manual perlu persetujuan Owner.`, String(l.price));
                    if (v === null) return;
                    const price = Number(v.replace(/\D/g, ''));
                    patch(i, { price, manual: price !== f.u.price_retail && price !== f.u.price_wholesale });
                  }}>{rp(lineTotal(l))}</button>
                </div>
              </div>);
          })}
          {cart.lines.length > 0 && <div className="two">
            <Field label="Diskon (Rp)"><Money value={cart.discount} onChange={(v) => setCart((c) => ({ ...c, discount: v }))} /></Field>
            <Field label="Catatan"><input className="input" placeholder="Opsional…" value={cart.note} onChange={(e) => setCart((c) => ({ ...c, note: e.target.value }))} /></Field>
          </div>}
        </div>
        <footer>
          <div className="sum"><span className="muted">Subtotal</span><b className="mono">{rp(t.subtotal)}</b></div>
          <div className="sum total"><span>Total Tagihan</span><b className="mono">{rp(t.total)}</b></div>
          <button type="button" className="btn primary block lg" disabled={!cart.lines.length || cart.lines.some((l) => !l.qty)} onClick={() => setModal(customer ? 'pay' : 'checkout-customer')}><CreditCard size={18} /> Bayar {rp(t.total)}</button>
        </footer>
      </aside>

      {cart.lines.length > 0 && !sheet && <div className="cartbar"><div><small>{qty(count)} item di keranjang</small><b className="mono">{rp(t.total)}</b></div>
        <button type="button" className="btn primary" onClick={() => setSheet(true)}>Lihat Keranjang <ChevronUp size={16} /></button></div>}

      {(modal === 'customer' || modal === 'checkout-customer') && <CustomerModal checkout={modal === 'checkout-customer'} onClose={() => setModal(null)} onPick={(c, type) => pickCustomer(c, type, modal === 'checkout-customer')} />}
      {picking && picked.length > 0 && <VariantPicker variants={picked} type={cart.type} onClose={() => setPicking(null)} onPick={(p) => { add(p); setPicking(null); setQ(''); toast(`${p.name} ditambahkan`); }} />}
      {modal === 'scan' && <Scanner onClose={() => setModal(null)} onCode={(c) => { scanned(c); setModal(null); }} />}
      {modal === 'pay' && <PayModal cart={cart} customer={customer} online={online} onClose={() => setModal(null)} onDone={(r) => { setModal(null); setSheet(false); setCart(() => EMPTY); setReceipt(r); }} />}
    </div>
  );
}
