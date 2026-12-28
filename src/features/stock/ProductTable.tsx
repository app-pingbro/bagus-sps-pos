import { useEffect, useState } from 'react';
import { ArrowUpDown, Pencil, Eye, EyeOff, Trash2, RotateCcw, ChevronRight, ChevronDown } from 'lucide-react';
import { usePos } from '../../App';
import { write } from '../../lib/store';
import { Badge, Table, toast } from '../../components/ui';
import { rp } from '../../lib/format';
import { groupName, pcs, pcsSize, toPcs } from '../../lib/stock';
import type { Product } from '../../lib/types';
import { AdjustModal, ConfirmModal, type Confirm } from './StockActions';

type Props = { q: string; costs?: Record<string, number>; blocked: boolean; online: boolean; onEdit: (p: Product, focusVariant?: boolean) => void };

export function ProductTable({ q, costs, blocked, online, onEdit }: Props) {
  const { pos } = usePos();
  const [archive, setArchive] = useState(false);
  const [adjust, setAdjust] = useState<Product | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => setOpen({}), [q]);
  const catName = (id: string | null) => pos.categories.find((c) => c.id === id)?.name ?? '—';
  const archived = pos.products.filter((p) => p.archived).length;
  const inView = pos.products.filter((p) => !!p.archived === (archive && archived > 0));
  const needle = q.trim().toLowerCase();
  const has = (text: string) => text.toLowerCase().includes(needle);
  const match = (p: Product) => has(`${p.name} ${p.sku} ${p.barcode ?? ''} ${catName(p.category_id)}`);
  // varian satu produk induk (group_id) dikumpulkan; hanya tampilan, datanya tetap per varian
  const groups = new Map<string, Product[]>();
  for (const p of inView) { const k = p.group_id ?? p.id; const g = groups.get(k); if (g) g.push(p); else groups.set(k, [p]); }
  const list = [...groups.entries()].filter(([, v]) => v.some(match));
  const state = async (op: 'show' | 'restore', items: Product[]) => {
    try { await write('product_state', { op, ids: items.map((p) => p.id) }); toast(op === 'show' ? 'Produk tampil di Kasir' : 'Produk dipulihkan'); } catch (e: any) { toast(e.message, 'error'); }
  };
  const act = (label: string, name: string, Icon: typeof Eye, run: () => void, tone = '', off = !online) =>
    <button type="button" className={`act ${tone}`} aria-label={`${label} ${name}`} title={off ? `${label}: perlu online dan antrean terkirim` : label} disabled={off} onClick={run}><Icon size={16} /></button>;
  // klik di kolom aksi tidak boleh ikut membuka baris
  const guard = { onClick: (e: { stopPropagation: () => void }) => e.stopPropagation(), onKeyDown: (e: { stopPropagation: () => void }) => e.stopPropagation() };
  const cost = (p: Product) => Number(costs?.[p.id] ?? 0) * pcsSize(p);
  const range = (values: number[]) => { const a = Math.min(...values), b = Math.max(...values); return a === b ? rp(a) : `${rp(a)} – ${rp(b)}`; };
  const out = (p: Product) => !p.unlimited && Number(p.stock) <= 0;
  const low = (p: Product) => !p.unlimited && !out(p) && Number(p.stock) <= p.min_stock;
  const status = (p: Product) => p.archived ? <Badge value="Arsip" /> : !p.active ? <Badge value="Disembunyikan" /> : out(p) ? <Badge value="Habis" tone="red" /> : low(p) ? <Badge value="Menipis" tone="amber" /> : <Badge value="Aman" tone="green" />;

  const row = (p: Product, child = false) => {
    const name = child ? p.name : groupName(p);
    return {
      key: p.id, onClick: p.archived ? undefined : () => onEdit(p, child), className: child ? `variant-row ${needle && has(`${p.sku} ${p.barcode ?? ''} ${p.variant_name}`) ? 'found' : ''}` : '',
      cells: [
        <span className="mono small">{p.sku}</span>,
        <span className="two-line"><b>{child ? p.variant_name : name}</b></span>,
        child ? <span className="muted">—</span> : catName(p.category_id),
        p.unlimited ? <Badge value="Unlimited" tone="cyan" /> : <span className="mono">{pcs(p.stock, pcsSize(p))}</span>,
        <span className="mono muted">{p.unlimited ? '—' : pcs(p.min_stock, pcsSize(p))}</span>,
        <span className="mono">{costs ? rp(cost(p)) : '…'}</span>,
        <span className="mono">{p.units[0] ? rp(p.units[0].price_retail) : '—'}</span>,
        status(p),
        <span className="acts" {...guard}>
          {p.archived ? act('Pulihkan', p.name, RotateCcw, () => state('restore', [p])) : <>
            {!p.unlimited && act('Atur Stok', p.name, ArrowUpDown, () => setAdjust(p), 'blue', blocked)}
            {act(child ? 'Edit Varian' : 'Edit Produk', p.name, Pencil, () => onEdit(p, child))}
            {p.active ? act(child ? 'Sembunyikan Varian' : 'Sembunyikan Produk', p.name, EyeOff, () => setConfirm({ op: 'hide', product: p }), 'orange') : act('Tampilkan di Kasir', p.name, Eye, () => state('show', [p]))}
            {act(child ? 'Hapus Varian' : 'Hapus Produk', p.name, Trash2, () => setConfirm({ op: 'delete', product: p }), 'red')}
          </>}
        </span>],
    };
  };

  const parent = (gid: string, items: Product[]) => {
    const first = items[0], name = groupName(first), isArchive = !!first.archived;
    // pencarian yang hanya cocok di SKU/nama varian langsung membuka daftar variannya
    const auto = !!needle && !has(`${name} ${catName(first.category_id)}`);
    const shown = open[gid] ?? auto;
    const counted = items.filter((p) => !p.unlimited);
    const hidden = items.filter((p) => !p.active);
    const live = items.filter((p) => p.active);
    const nOut = live.filter(out).length, nLow = live.filter(low).length;
    return {
      key: gid, onClick: isArchive ? undefined : () => onEdit(first), className: `parent-row ${shown ? 'open' : ''}`,
      sub: shown ? items.map((p) => row(p, true)) : undefined,
      cells: [
        <span {...guard}><button type="button" className="variant-toggle" aria-expanded={shown} aria-label={`${shown ? 'Tutup' : 'Lihat'} varian ${name}`} onClick={() => setOpen({ ...open, [gid]: !shown })}>
          {shown ? <ChevronDown size={16} /> : <ChevronRight size={16} />} {items.length} Varian</button></span>,
        <span className="two-line"><b>{name}</b></span>,
        catName(first.category_id),
        !counted.length ? <Badge value="Unlimited" tone="cyan" /> : <span className="two-line"><span className="mono">{pcs(counted.reduce((s, p) => s + toPcs(p.stock, pcsSize(p)), 0), 1)}</span>{counted.length < items.length && <small>+ {items.length - counted.length} unlimited</small>}</span>,
        <span className="mono muted">—</span>,
        <span className="mono">{costs ? range(items.map(cost)) : '…'}</span>,
        <span className="mono">{range(items.map((p) => p.units[0]?.price_retail ?? 0))}</span>,
        isArchive ? <Badge value="Arsip" /> : !live.length ? <Badge value="Disembunyikan" /> : nOut ? <Badge value={`${nOut} Habis`} tone="red" /> : nLow ? <Badge value={`${nLow} Menipis`} tone="amber" /> : <Badge value="Aman" tone="green" />,
        <span className="acts" {...guard}>
          {isArchive ? act('Pulihkan', name, RotateCcw, () => state('restore', items)) : <>
            {act('Edit Produk', name, Pencil, () => onEdit(first))}
            {live.length ? act('Sembunyikan Produk', name, EyeOff, () => setConfirm({ op: 'hide', product: first, whole: true }), 'orange') : act('Tampilkan di Kasir', name, Eye, () => state('show', hidden))}
            {act('Hapus Produk', name, Trash2, () => setConfirm({ op: 'delete', product: first, whole: true }), 'red')}
          </>}
        </span>],
    };
  };

  return (
    <>
      {archived > 0 && <label className="check"><input type="checkbox" checked={archive} onChange={(e) => setArchive(e.target.checked)} /> Tampilkan arsip ({archived})</label>}
      <div className="card product-table"><Table head={['SKU', 'Produk', 'Kategori', 'Stok', 'Stok minimum', 'Modal / pcs', 'Harga Jual', 'Status', 'Aksi']}
        rows={list.map(([key, items]) => (items[0].group_id ? parent(key, items) : row(items[0])))} /></div>
      {adjust && <AdjustModal product={adjust} onClose={() => setAdjust(null)} />}
      {confirm && <ConfirmModal {...confirm} onClose={() => setConfirm(null)} />}
    </>
  );
}
