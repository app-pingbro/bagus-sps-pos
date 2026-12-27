import { wa } from '../features/wa/api';
import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, RotateCcw, Upload } from 'lucide-react';
import { usePos } from '../App';
import { useData, useStatus, write } from '../lib/store';
import { Action, Badge, Field, LoadError, Modal, Table, Tabs, toast } from '../components/ui';
import { fDateTime, rp } from '../lib/format';
import { Detail } from './Sales';
import { ImportCustomers } from '../features/partners/ImportCustomers';

export default function Partners() {
  const { pos } = usePos();
  const mgr = pos.me.role !== 'cashier';
  const { online } = useStatus();
  const [tab, setTab] = useState<'Pelanggan' | 'Supplier'>('Pelanggan');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<any>(null);
  const [importing, setImporting] = useState(false);
  const { data, loading, error, reload } = useData('partners');
  const type = tab === 'Supplier' ? 'supplier' : 'customer';
  const [archived, setArchived] = useState(false);
  const list: any[] = ((tab === 'Supplier' ? data?.suppliers : data?.customers) ?? []).filter((x: any) => !!x.archived === archived).filter((x: any) => `${x.name} ${x.phone}`.toLowerCase().includes(q.toLowerCase()));
  const act = async (x: any, op: 'delete' | 'restore') => {
    if (op === 'delete' && !window.confirm(`Hapus ${x.name}? Bila sudah punya transaksi, data diarsipkan agar riwayat tetap utuh.`)) return;
    try {
      const r = await write('partner_state', { id: x.id, type, op });
      toast(op === 'restore' ? 'Data diaktifkan kembali' : r.archived ? 'Sudah punya transaksi: data diarsipkan' : 'Data dihapus'); reload();
    } catch (e: any) { toast(e.message, 'error'); }
  };
  const icon = (label: string, Icon: typeof Pencil, run: () => void, tone = '') => <button type="button" className={`btn icon ghost ${tone}`} aria-label={label} title={label} disabled={!online}
    onClick={(e) => { e.stopPropagation(); run(); }} onKeyDown={(e) => e.stopPropagation()}><Icon size={16} /></button>;
  return (
    <div className="stack">
      {mgr && <Tabs items={['Pelanggan', 'Supplier'] as const} value={tab} onChange={setTab} />}
      <div className="toolbar"><input className="input grow" placeholder="Cari nama atau WhatsApp…" aria-label="Cari" value={q} onChange={(e) => setQ(e.target.value)} />
        {mgr && <label className="check"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Tampilkan arsip</label>}
        {mgr && tab === 'Pelanggan' && <button type="button" className="btn" disabled={!online || !data} onClick={() => setImporting(true)}><Upload size={18} /> Import Customer</button>}
        <button type="button" className="btn primary" disabled={!online} onClick={() => setEdit({ name: '', phone: '', address: '', email: '', price_type: 'eceran' })}><Plus size={18} /> Tambah {tab}</button></div>
      {!data && !loading ? <LoadError error={error} onRetry={reload} /> :
        <div className="card"><Table loading={!data} head={['Nama', 'WhatsApp', ...(tab === 'Pelanggan' ? ['Tipe harga'] : ['Alamat']), tab === 'Pelanggan' ? 'Total pembelian' : 'Total belanja', tab === 'Pelanggan' ? 'Piutang' : 'Hutang', ...(mgr ? ['Aksi'] : [])]}
          rows={list.map((x) => ({ key: x.id, onClick: () => setEdit(x), cells: [<b>{x.name}</b>, x.phone || '—', tab === 'Pelanggan' ? <Badge value={x.price_type} tone={x.price_type === 'grosir' ? 'cyan' : 'gray'} /> : x.address || '—', <span className="mono">{rp(x.total)}</span>, <b className="mono">{rp(x.due)}</b>, ...(mgr ? [<span className="row-actions">{archived
            ? icon(`Aktifkan ${x.name}`, RotateCcw, () => act(x, 'restore'))
            : <>{icon(`Edit ${x.name}`, Pencil, () => setEdit(x))}{icon(`Hapus ${x.name}`, Trash2, () => act(x, 'delete'), 'danger')}</>}</span>] : [])] }))} /></div>}
      {edit && <PartnerModal type={type} value={edit} onClose={() => setEdit(null)} />}
      {importing && data && <ImportCustomers existing={data.customers} onClose={() => { setImporting(false); reload(); }} />}
    </div>
  );
}

function WaContact({ id, readOnly }: { id: string; readOnly: boolean }) {
  const [c, set] = useState<any>(null);
  const load = () => wa('contact', { customer_id: id }).then(set).catch(() => set(null));
  useEffect(() => { load(); }, [id]);
  if (!c) return null;
  return (<>
    <label className="check"><input type="checkbox" disabled={readOnly} checked={!c.optout} onChange={async (e) => {
      try { await wa('optout', { customer_id: id, value: !e.target.checked }); await load(); } catch (x: any) { toast(x.message, 'error'); }
    }} /> Kirim invoice & konfirmasi pembayaran lewat WhatsApp</label>
    <p className="muted small">{!c.valid ? 'Nomor WhatsApp belum valid, pesan tidak akan dikirim.' : c.last ? `Pesan terakhir: ${c.last.number} · ${c.last.status} · ${fDateTime(c.last.at)}` : 'Belum ada pesan untuk pelanggan ini.'}</p>
  </>);
}

function PartnerModal({ type, value, onClose }: { type: string; value: any; onClose: () => void }) {
  const { pos } = usePos();
  const [p, set] = useState(value);
  const [open, setOpen] = useState<string | null>(null);
  const history = useData(value.id ? 'partner_history' : null, { id: value.id, type });
  const readOnly = !!value.id && pos.me.role === 'cashier';
  const input = (k: string, label: string, mode?: 'tel' | 'email') => <Field label={label}><input className="input" inputMode={mode} disabled={readOnly} value={p[k] ?? ''} onChange={(e) => set({ ...p, [k]: e.target.value })} /></Field>;
  return (
    <Modal wide title={value.id ? value.name : `Tambah ${type === 'supplier' ? 'Supplier' : 'Pelanggan'}`} onClose={onClose}
      footer={readOnly ? undefined : <><button type="button" className="btn" onClick={onClose}>Batal</button><Action disabled={!p.name.trim()} run={async () => { await write('partner', { ...p, type }); toast('Tersimpan'); onClose(); }}>Simpan</Action></>}>
      <div className="two">{input('name', 'Nama')}{input('phone', 'WhatsApp', 'tel')}{input('address', 'Alamat')}{input('email', 'Email (opsional)', 'email')}
        {type === 'customer' && <Field label="Tipe harga"><select className="input" disabled={readOnly || pos.me.role === 'cashier'} value={p.price_type} onChange={(e) => set({ ...p, price_type: e.target.value })}><option value="eceran">Eceran</option><option value="grosir">Grosir</option></select></Field>}
        {type === 'customer' && input('note', 'Catatan (opsional)')}</div>
      {value.id && type === 'customer' && <WaContact id={value.id} readOnly={readOnly} />}
      {value.id && <><h3>Riwayat transaksi</h3><Table loading={!history.data} head={['Nomor', 'Waktu', 'Total', 'Dibayar', 'Sisa']}
        rows={(history.data ?? []).map((s: any) => ({ key: s.id, onClick: type === 'customer' ? () => setOpen(s.id) : undefined, cells: [<span className="mono small">{s.number}</span>, fDateTime(s.created_at), <span className="mono">{rp(s.total)}</span>, <span className="mono">{rp(s.paid)}</span>, <b className="mono">{rp(s.due)}</b>] }))} />
        <p className="muted small">{type === 'customer' ? 'Buka transaksi untuk menerima pelunasan.' : 'Pelunasan hutang ada di Manajemen Stok → Pembelian.'}</p></>}
      {open && <Detail id={open} onClose={() => { setOpen(null); history.reload(); }} />}
    </Modal>
  );
}
