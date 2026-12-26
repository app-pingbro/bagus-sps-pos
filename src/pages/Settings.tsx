import { useState } from 'react';
import { usePos } from '../App';
import { useData, write } from '../lib/store';
import { backend, isDemo } from '../lib/backend';
import { Action, Badge, Field, LoadError, Modal, Money, Table, Tabs, toast } from '../components/ui';
import { fDateTime } from '../lib/format';
import { ReceiptEditor } from '../features/receipt/ReceiptEditor';
import { WaSettings } from '../features/wa/WaSettings';
import { PrinterSettings } from '../features/receipt/PrinterSettings';

export default function Settings() {
  const { pos } = usePos();
  const owner = pos.me.role === 'owner';
  const tabs = owner ? ['Toko', 'Struk', 'Printer', 'WhatsApp', 'Pengguna', 'Akun Kas', 'Impor Produk', 'Audit Log', 'Tampilan'] : ['Tampilan', 'Printer'];
  const [tab, setTab] = useState(tabs[0]);
  return (
    <div className="stack">
      <Tabs items={tabs} value={tab} onChange={setTab} />
      {tab === 'Toko' && <Store />}
      {tab === 'Struk' && <ReceiptEditor />}
      {tab === 'Printer' && <PrinterSettings />}
      {tab === 'WhatsApp' && <WaSettings />}
      {tab === 'Pengguna' && <Users />}
      {tab === 'Akun Kas' && <Accounts />}
      {tab === 'Impor Produk' && <Import />}
      {tab === 'Audit Log' && <Logs />}
      {tab === 'Tampilan' && <div className="card pad narrow"><h2>Mode tampilan</h2><p className="muted">Disimpan per pengguna.</p>
        <div className="seg wide">{[false, true].map((d) => <button type="button" key={String(d)} className={pos.me.dark === d ? 'on' : ''} onClick={() => { document.documentElement.dataset.theme = d ? 'dark' : 'light'; write('prefs', { dark: d }).catch((e) => toast(e.message, 'error')); }}>{d ? 'Gelap' : 'Terang'}</button>)}</div></div>}
    </div>
  );
}

function Store() {
  const { pos } = usePos();
  const [s, set] = useState(pos.settings);
  const text = (k: 'store_name' | 'tagline' | 'address' | 'phone', label: string) => <Field label={label}><input className="input" value={s[k]} onChange={(e) => set({ ...s, [k]: e.target.value })} /></Field>;
  const num = (k: 'discount_limit_pct' | 'min_dp_pct', label: string) => <Field label={label}><input className="input mono" type="number" min="0" max="100" value={s[k]} onChange={(e) => set({ ...s, [k]: Number(e.target.value) })} /></Field>;
  const approvalOn = pos.settings.credit_approval !== false;
  const setApproval = async (active: boolean) => {
    if (active === approvalOn) return;
    try { await write('credit_approval', { active }); toast(`Persetujuan Owner ${active ? 'diaktifkan' : 'dinonaktifkan'}`); } catch (e: any) { toast(e.message, 'error'); }
  };
  return (<>
    <div className="card pad narrow"><h2>Persetujuan DP / Bayar Nanti</h2>
      <div className="field"><span>Persetujuan Owner</span><div className="seg wide">
        {([[true, 'Aktif'], [false, 'Nonaktif']] as const).map(([v, label]) => <button type="button" key={label} aria-pressed={approvalOn === v} className={approvalOn === v ? 'on' : ''} onClick={() => setApproval(v)}>{label}</button>)}</div></div>
      <p className="muted small">{approvalOn ? 'Setiap transaksi DP dan Bayar Nanti dari Admin/Kasir menunggu persetujuan Owner.' : 'Admin/Kasir dapat memproses DP dan Bayar Nanti tanpa persetujuan. DP minimum hanya menjadi saran.'} Berlaku langsung tanpa tombol Simpan.</p></div>
    <div className="card pad narrow"><h2>Profil toko & batasan</h2>
      <div className="two">{text('store_name', 'Nama toko')}{text('tagline', 'Keterangan')}{text('address', 'Alamat')}{text('phone', 'Telepon')}
        {num('discount_limit_pct', 'Batas diskon Admin/Kasir (%)')}{num('min_dp_pct', 'DP minimum (%)')}
        <Field label="Batas pengeluaran Kasir"><Money value={s.cashier_expense_limit} onChange={(v) => set({ ...s, cashier_expense_limit: v })} /></Field></div>
      <p className="muted small">Logo, ucapan, ukuran kertas, dan isi struk diatur di tab Struk.</p>
      <Action run={async () => { await write('settings', { ...s, paper_mm: pos.settings.paper_mm, footer: pos.settings.footer }); toast('Pengaturan disimpan'); }}>Simpan</Action></div>
  </>);
}

function Users() {
  const { data, loading, error, reload } = useData<any[]>('users');
  const [edit, setEdit] = useState<any>(null);
  return (
    <>
      <div className="toolbar"><span /><button type="button" className="btn primary" onClick={() => setEdit({ full_name: '', email: '', role: 'cashier', active: true, password: '' })}>Tambah Pengguna</button></div>
      {!data && !loading ? <LoadError error={error} onRetry={reload} /> : <div className="card"><Table loading={!data} head={['Nama', 'Email', 'Peran', 'Status']}
        rows={(data ?? []).map((u) => ({ key: u.id, onClick: u.role === 'owner' ? undefined : () => setEdit({ ...u, password: '' }), cells: [<b>{u.full_name}</b>, u.email, u.role, <Badge value={u.active ? 'Aktif' : 'Nonaktif'} tone={u.active ? 'green' : 'red'} />] }))} /></div>}
      {edit && <Modal title={edit.id ? 'Ubah Pengguna' : 'Pengguna Baru'} onClose={() => setEdit(null)} footer={<Action run={async () => {
        const api = await backend();
        if (!edit.id) await api.manageUser({ action: 'create', ...edit });
        else { await write('user', edit); if (edit.password) await api.manageUser({ action: 'reset', id: edit.id, password: edit.password }); }
        toast('Pengguna disimpan'); setEdit(null); reload();
      }}>Simpan</Action>}>
        <Field label="Nama"><input className="input" value={edit.full_name} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} /></Field>
        <Field label="Email"><input className="input" type="email" disabled={!!edit.id} value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
        <Field label={edit.id ? 'Kata sandi baru (kosongkan bila tetap)' : 'Kata sandi awal'} hint="Minimal 8 karakter"><input className="input" type="password" autoComplete="new-password" value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} /></Field>
        <Field label="Peran"><select className="input" value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })}><option value="cashier">Kasir</option><option value="admin">Admin</option></select></Field>
        {edit.role === 'admin' && <label className="check"><input type="checkbox" checked={!!edit.can_view_profit} onChange={(e) => setEdit({ ...edit, can_view_profit: e.target.checked })} /> Izinkan melihat keuntungan</label>}
        {edit.id && <label className="check"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Akun aktif</label>}
        {isDemo && <p className="muted small">Mode demo: akun baru masuk tanpa kata sandi.</p>}
      </Modal>}
    </>
  );
}

function Accounts() {
  const { pos } = usePos();
  const [name, setName] = useState('');
  const [type, setType] = useState('bank');
  return (
    <div className="card pad narrow"><h2>Akun kas, bank, QRIS</h2>
      {pos.accounts.map((a) => <div className="sum" key={a.id}><span>{a.name}</span><button type="button" className="link" onClick={() => { const n = window.prompt('Nama akun', a.name); if (n?.trim()) write('account', { id: a.id, name: n.trim() }).catch((e) => toast(e.message, 'error')); }}>Ubah nama</button></div>)}
      <div className="two"><Field label="Nama akun baru"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Jenis"><select className="input" value={type} onChange={(e) => setType(e.target.value)}><option value="bank">Bank</option><option value="cash">Kas</option><option value="qris">QRIS</option></select></Field></div>
      <Action disabled={!name.trim()} run={async () => { await write('account', { name, type }); setName(''); toast('Akun ditambahkan'); }}>Tambah Akun</Action>
      <p className="muted small">Saldo awal dicatat di Cashflow & Laporan → Catat Kas → Saldo awal.</p></div>
  );
}

const COLUMNS = ['sku', 'nama', 'kategori', 'satuan_dasar', 'stok_awal', 'modal_per_satuan_dasar', 'stok_minimum', 'satuan_jual', 'isi', 'harga_eceran', 'harga_grosir'];
function Import() {
  const { pos } = usePos();
  const [log, setLog] = useState<string[]>([]);
  const run = async (file: File) => {
    const text = (await file.text()).replace(/^\uFEFF/, '');
    const sep = text.split('\n')[0].includes(';') ? ';' : ',';
    const parse = (l: string) => [...l.matchAll(new RegExp(`(?:^|${sep})("(?:[^"]|"")*"|[^${sep}]*)`, 'g'))].map((m) => m[1].replace(/^"|"$/g, '').replace(/""/g, '"').trim());
    const [head, ...lines] = text.split(/\r?\n/).filter((l) => l.trim());
    const h = parse(head).map((x) => x.toLowerCase());
    if (COLUMNS.some((c) => !h.includes(c))) return toast('Kolom tidak lengkap. Pakai templat.', 'error');
    const out: string[] = []; let ok = 0;
    for (const [i, l] of lines.entries()) {
      const v = Object.fromEntries(parse(l).map((x, j) => [h[j], x]));
      try {
        if (pos.products.some((p) => p.sku.toLowerCase() === v.sku.toLowerCase())) throw new Error('SKU sudah ada, dilewati');
        const category = pos.categories.find((c) => c.name.toLowerCase() === v.kategori.toLowerCase());
        await write('product', { sku: v.sku, name: v.nama, category_id: category?.id, base_unit: v.satuan_dasar, opening_stock: Number(v.stok_awal || 0), cost: Number(v.modal_per_satuan_dasar || 0), min_stock: Number(v.stok_minimum || 0),
          units: [{ name: v.satuan_jual, factor: Number(v.isi), price_retail: Number(v.harga_eceran), price_wholesale: Number(v.harga_grosir) }] });
        ok++;
      } catch (e: any) { out.push(`Baris ${i + 2}: ${e.message}`); }
    }
    setLog([`${ok} produk diimpor.`, ...out]);
  };
  return (
    <div className="card pad narrow"><h2>Impor produk dari Excel</h2><p className="muted">Isi templat di Excel, simpan sebagai CSV, lalu unggah. Angka ditulis tanpa titik ribuan.</p>
      <div className="row"><a className="btn" download="templat-produk.csv" href={'data:text/csv;charset=utf-8,' + encodeURIComponent(COLUMNS.join(';') + '\nTNT-HTM-1K;Tinta Hitam 1Kg;Tinta;gram;10000;70;3000;1 kg;1000;105000;98000\n')}>Unduh Templat</a>
        <label className="btn primary">Unggah CSV<input type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) run(f); e.target.value = ''; }} /></label></div>
      {log.map((l, i) => <div key={i}>{l}</div>)}</div>
  );
}

function Logs() {
  const { data } = useData<any[]>('logs');
  return <div className="card"><Table loading={!data} head={['Waktu', 'Pengguna', 'Jenis', 'Keterangan']} rows={(data ?? []).map((l) => ({ key: String(l.id), cells: [fDateTime(l.created_at), l.who ?? '—', l.action, <details><summary>{l.detail || '—'}</summary><pre>{JSON.stringify(l.data, null, 1)}</pre></details>] }))} /></div>;
}
