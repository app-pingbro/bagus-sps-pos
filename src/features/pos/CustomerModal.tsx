import { useState } from 'react';
import { Plus } from 'lucide-react';
import { usePos } from '../../App';
import { Modal, Field, toast, Action } from '../../components/ui';
import { defaultPriceType } from '../../lib/cart';
import { useStatus, write } from '../../lib/store';
import type { PickedCustomer } from './cartState';

/** `type` kosong = pelanggan baru, jenis harga keranjang tidak diubah. */
export function CustomerModal({ checkout, onClose, onPick }: { checkout?: boolean; onClose: () => void; onPick: (c: PickedCustomer, type?: 'eceran' | 'grosir') => void }) {
  const { pos } = usePos();
  const { online } = useStatus();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const found = pos.customers.filter((c) => `${c.name} ${c.phone}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 30);
  const startAdd = () => {
    const isPhone = /^[\d+\s-]+$/.test(q.trim());
    setName(isPhone ? '' : q.trim()); setPhone(isPhone ? q.trim() : ''); setAdding(true);
  };
  return (
    <Modal title={adding ? 'Tambah Pelanggan Baru' : 'Pilih Pelanggan'} sub={checkout ? 'Wajib dipilih sebelum pembayaran' : undefined} onClose={onClose}>
      {!adding ? <>
        <input className="input" autoFocus placeholder="Cari nama atau WhatsApp…" aria-label="Cari pelanggan" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="picklist">
          {found.map((c) => <button type="button" key={c.id} onClick={() => onPick({ id: c.id, name: c.name, phone: c.phone }, defaultPriceType(c))}><b>{c.name}</b><small>{c.phone || '—'} · {c.price_type}</small></button>)}
        </div>
        {!found.length && <div className="empty">Pelanggan tidak ditemukan.</div>}
        <button type="button" className={`btn block ${found.length ? '' : 'primary'}`} onClick={startAdd}><Plus size={18} /> Tambah Pelanggan Baru</button>
      </> : <>
        <div className="two"><Field label="Nama"><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="WhatsApp"><input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field></div>
        {!online && <div className="alert amber">Menambah pelanggan baru membutuhkan internet.</div>}
        <div className="row">
          <button type="button" className="btn" onClick={() => setAdding(false)}>Kembali</button>
          <Action disabled={!name.trim() || !online} run={async () => {
            const r = await write('partner', { type: 'customer', name: name.trim(), phone: phone.trim() });
            toast('Pelanggan ditambahkan'); onPick({ id: r.id, name: name.trim(), phone: phone.trim() });
          }}>{checkout ? 'Simpan & Lanjut Bayar' : 'Simpan & Pilih'}</Action>
        </div>
      </>}
    </Modal>
  );
}
