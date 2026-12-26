import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { usePos } from '../../App';
import { Action, Field, Modal, toast } from '../../components/ui';
import { useStatus, write } from '../../lib/store';

type Cat = { id: string; name: string };

export function Categories() {
  const { pos } = usePos();
  const { online } = useStatus();
  const [name, setName] = useState('');
  const [edit, setEdit] = useState<Cat | null>(null);
  const [drop, setDrop] = useState<Cat | null>(null);
  const [next, setNext] = useState('');
  const used = (id: string) => pos.products.filter((p) => !p.archived && p.category_id === id).length;
  return (
    <div className="card pad">
      <p className="muted small">Kategori muncul di Kasir setelah berisi minimal satu produk aktif.</p>
      <div className="row"><input className="input grow" placeholder="Kategori baru" aria-label="Kategori baru" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        <Action disabled={!online || !name.trim()} run={async () => { await write('category', { name }); setName(''); toast('Kategori disimpan'); }}>Tambah</Action></div>
      {pos.categories.map((c) => <div className="sum cat-row" key={c.id}>
        <span>{c.name}</span>
        <span className="row"><span className="muted">{used(c.id)} produk</span>
          <button type="button" className="btn icon" aria-label={`Ubah kategori ${c.name}`} disabled={!online} onClick={() => { setNext(c.name); setEdit(c); }}><Pencil size={16} /></button>
          <button type="button" className="btn icon" aria-label={`Hapus kategori ${c.name}`} disabled={!online} onClick={() => setDrop(c)}><Trash2 size={16} /></button></span>
      </div>)}
      {edit && <Modal title="Ubah Kategori" onClose={() => setEdit(null)} footer={<>
        <button type="button" className="btn" onClick={() => setEdit(null)}>Batal</button>
        <Action disabled={!online || !next.trim()} run={async () => { await write('category', { op: 'rename', id: edit.id, name: next }); setEdit(null); toast('Kategori diubah'); }}>Simpan</Action></>}>
        <Field label="Nama kategori"><input className="input" autoFocus maxLength={40} value={next} onChange={(e) => setNext(e.target.value)} /></Field>
      </Modal>}
      {drop && <Modal title="Hapus Kategori" onClose={() => setDrop(null)} footer={<>
        <button type="button" className="btn" onClick={() => setDrop(null)}>Batal</button>
        <Action disabled={!online} run={async () => { await write('category', { op: 'delete', id: drop.id }); setDrop(null); toast('Kategori dihapus'); }}>Hapus</Action></>}>
        <p>Hapus kategori <b>{drop.name}</b>?</p>
        <p className="muted">{used(drop.id) ? `${used(drop.id)} produk di dalamnya tidak ikut terhapus, hanya menjadi tanpa kategori.` : 'Kategori ini tidak berisi produk aktif.'}</p>
      </Modal>}
    </div>
  );
}
