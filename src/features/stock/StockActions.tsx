import { useState } from 'react';
import { usePos } from '../../App';
import { write } from '../../lib/store';
import { Action, Field, Modal, toast } from '../../components/ui';
import { fromPcs, groupName, pcs, pcsSize, toPcs } from '../../lib/stock';
import type { Product } from '../../lib/types';

export function AdjustModal({ product, onClose }: { product: Product; onClose: () => void }) {
  const { pos } = usePos();
  const p = pos.products.find((x) => x.id === product.id) ?? product;
  const size = pcsSize(p);
  const [dir, setDir] = useState<'masuk' | 'keluar'>('masuk');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const n = Math.abs(Number(amount)) * (dir === 'keluar' ? -1 : 1);
  return (
    <Modal title="Atur Stok" sub={p.name} onClose={onClose} footer={<><button type="button" className="btn" onClick={onClose}>Batal</button>
      <Action disabled={!Number(amount) || !note.trim()} run={async () => { await write('stock', { kind: dir, product_id: p.id, qty: fromPcs(n, size), note }); toast('Stok diperbarui'); onClose(); }}>Simpan Stok</Action></>}>
      <div className="seg" role="group" aria-label="Jenis">{(['masuk', 'keluar'] as const).map((v) => <button type="button" key={v} className={dir === v ? 'on' : ''} aria-pressed={dir === v} onClick={() => setDir(v)}>{v === 'masuk' ? 'Tambah' : 'Kurangi'}</button>)}</div>
      <Field label="Jumlah (pcs)"><input className="input mono" type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      <Field label="Alasan"><input className="input" placeholder="Barang masuk, rusak, koreksi…" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <p role="status">Stok: <b className="mono">{pcs(p.stock, size)}</b> → <b className="mono">{(toPcs(p.stock, size) + (n || 0)).toLocaleString('id-ID', { maximumFractionDigits: 2 })} pcs</b></p>
    </Modal>
  );
}

export type Confirm = { op: 'hide' | 'delete'; product: Product; whole?: boolean };

export function ConfirmModal({ op, product, whole, onClose }: Confirm & { onClose: () => void }) {
  const { pos } = usePos();
  const siblings = product.group_id ? pos.products.filter((x) => x.group_id === product.group_id && !x.archived) : [product];
  const [all, setAll] = useState(!!whole);
  const targets = all ? siblings : [product];
  // dari baris produk induk: berlaku untuk seluruh varian, jadi disebutkan jelas
  const left = targets.reduce((s, x) => s + (x.unlimited ? 0 : Math.max(toPcs(x.stock, pcsSize(x)), 0)), 0);
  const del = op === 'delete';
  return (
    <Modal title={del ? 'Hapus Produk' : 'Sembunyikan Produk'} sub={all ? groupName(product) : product.name} onClose={onClose}
      footer={<><button type="button" className="btn" onClick={onClose}>Batal</button>
        <Action run={async () => {
          const r = await write('product_state', { op, ids: targets.map((x) => x.id) });
          toast(!del ? 'Disembunyikan dari Kasir' : r.archived ? (r.deleted ? `${r.deleted} dihapus, ${r.archived} diarsipkan` : 'Diarsipkan karena sudah punya riwayat') : 'Produk dihapus'); onClose();
        }}>{del ? 'Hapus' : 'Sembunyikan'}</Action></>}>
      <p>{del ? 'Produk tanpa riwayat dihapus permanen dan tidak bisa dikembalikan. Produk yang sudah punya penjualan, pembelian, atau penyesuaian diarsipkan, sehingga riwayatnya tetap aman.'
        : 'Produk tidak tampil di Kasir. Data, stok, dan riwayatnya tetap ada dan bisa ditampilkan lagi kapan saja.'}</p>
      {whole && siblings.length > 1 && <p><b>Berlaku untuk semua {siblings.length} varian.</b></p>}
      {del && left > 0 && <div className="alert amber">Sisa stok {left.toLocaleString('id-ID')} pcs tidak lagi dihitung setelah dihapus.</div>}
      {!whole && siblings.length > 1 && <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Terapkan ke semua {siblings.length} varian</label>}
    </Modal>
  );
}
