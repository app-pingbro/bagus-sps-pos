import { useState } from 'react';
import { ArrowUpDown, Pencil, Eye, EyeOff, Trash2, RotateCcw } from 'lucide-react';
import { usePos } from '../../App';
import { write } from '../../lib/store';
import { Badge, Table, toast } from '../../components/ui';
import { rp } from '../../lib/format';
import { groupName, pcs, pcsSize } from '../../lib/stock';
import type { Product } from '../../lib/types';
import { AdjustModal, ConfirmModal, type Confirm } from './StockActions';

type Props = { q: string; costs?: Record<string, number>; blocked: boolean; online: boolean; onEdit: (p: Product) => void };

export function ProductTable({ q, costs, blocked, online, onEdit }: Props) {
  const { pos } = usePos();
  const [archive, setArchive] = useState(false);
  const [adjust, setAdjust] = useState<Product | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const catName = (id: string | null) => pos.categories.find((c) => c.id === id)?.name ?? '—';
  const archived = pos.products.filter((p) => p.archived).length;
  const list = pos.products.filter((p) => !!p.archived === (archive && archived > 0) && `${p.name} ${p.sku} ${p.barcode ?? ''} ${catName(p.category_id)}`.toLowerCase().includes(q.toLowerCase()));
  const state = async (op: 'show' | 'restore', p: Product) => {
    try { await write('product_state', { op, ids: [p.id] }); toast(op === 'show' ? 'Produk tampil di Kasir' : 'Produk dipulihkan'); } catch (e: any) { toast(e.message, 'error'); }
  };
  const act = (label: string, p: Product, Icon: typeof Eye, run: () => void, tone = '', off = !online) =>
    <button type="button" className={`act ${tone}`} aria-label={`${label} ${p.name}`} title={off ? `${label}: perlu online dan antrean terkirim` : label} disabled={off} onClick={run}><Icon size={16} /></button>;
  return (
    <>
      {archived > 0 && <label className="check"><input type="checkbox" checked={archive} onChange={(e) => setArchive(e.target.checked)} /> Tampilkan arsip ({archived})</label>}
      <div className="card product-table"><Table head={['SKU', 'Produk', 'Kategori', 'Stok', 'Stok minimum', 'Modal / pcs', 'Harga Jual', 'Status', 'Aksi']}
        rows={list.map((p) => ({ key: p.id, onClick: p.archived ? undefined : () => onEdit(p), cells: [
          <span className="mono small">{p.sku}</span>,
          <span className="two-line"><b>{groupName(p)}</b>{p.variant_name && <small>Varian: {p.variant_name}</small>}</span>,
          catName(p.category_id),
          p.unlimited ? <Badge value="Unlimited" tone="cyan" /> : <span className="mono">{pcs(p.stock, pcsSize(p))}</span>,
          <span className="mono muted">{p.unlimited ? '—' : pcs(p.min_stock, pcsSize(p))}</span>,
          <span className="mono">{costs ? rp(Number(costs[p.id] ?? 0) * pcsSize(p)) : '…'}</span>,
          <span className="mono">{p.units[0] ? rp(p.units[0].price_retail) : '—'}</span>,
          p.archived ? <Badge value="Arsip" /> : !p.active ? <Badge value="Disembunyikan" /> : p.unlimited ? <Badge value="Aman" tone="green" /> : Number(p.stock) <= 0 ? <Badge value="Habis" tone="red" /> : Number(p.stock) <= p.min_stock ? <Badge value="Menipis" tone="amber" /> : <Badge value="Aman" tone="green" />,
          // klik di kolom aksi tidak boleh ikut membuka baris
          <span className="acts" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
            {p.archived ? act('Pulihkan', p, RotateCcw, () => state('restore', p)) : <>
              {!p.unlimited && act('Atur Stok', p, ArrowUpDown, () => setAdjust(p), 'blue', blocked)}
              {act('Edit Produk', p, Pencil, () => onEdit(p))}
              {p.active ? act('Sembunyikan Produk', p, EyeOff, () => setConfirm({ op: 'hide', product: p }), 'orange') : act('Tampilkan di Kasir', p, Eye, () => state('show', p))}
              {act('Hapus Produk', p, Trash2, () => setConfirm({ op: 'delete', product: p }), 'red')}
            </>}
          </span>] }))} /></div>
      {adjust && <AdjustModal product={adjust} onClose={() => setAdjust(null)} />}
      {confirm && <ConfirmModal {...confirm} onClose={() => setConfirm(null)} />}
    </>
  );
}
