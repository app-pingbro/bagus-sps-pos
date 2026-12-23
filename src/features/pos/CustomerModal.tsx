import { useState } from 'react';
import { usePos } from '../../App';
import { Modal, Field, toast, Action } from '../../components/ui';
import { defaultPriceType } from '../../lib/cart';
import { write } from '../../lib/store';

export function CustomerModal({ onClose, onPick }: { onClose: () => void; onPick: (id: string | null, type: 'eceran' | 'grosir') => void }) {
  const { pos } = usePos();
  const [q, setQ] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  return (
    <Modal title="Pilih Pelanggan" onClose={onClose}>
      <input className="input" autoFocus placeholder="Cari nama atau WhatsApp…" aria-label="Cari pelanggan" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="picklist">
        <button type="button" onClick={() => onPick(null, 'eceran')}><b>Pelanggan Umum</b><small>Harga eceran</small></button>
        {pos.customers.filter((c) => `${c.name} ${c.phone}`.toLowerCase().includes(q.toLowerCase())).slice(0, 30).map((c) =>
          <button type="button" key={c.id} onClick={() => onPick(c.id, defaultPriceType(c))}><b>{c.name}</b><small>{c.phone || '—'} · {c.price_type}</small></button>)}
      </div>
      <h3>Tambah cepat</h3>
      <div className="two"><Field label="Nama"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="WhatsApp"><input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field></div>
      <Action disabled={!name.trim()} run={async () => { const r = await write('partner', { type: 'customer', name: name.trim(), phone }); toast('Pelanggan ditambahkan'); onPick(r.id, 'eceran'); }}>Simpan & Pilih</Action>
    </Modal>
  );
}
