import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { usePos } from '../../App';
import { write } from '../../lib/store';
import { Action, Field, toast } from '../../components/ui';
import { ReceiptImage, printReceipt } from '../../components/Receipt';
import { DEFAULT_TEMPLATE, SHOW_LABELS, sample, templateOf } from '../../lib/receipt';
import { readLogo } from '../../lib/image';
import type { Settings, ShowKey, Template } from '../../lib/types';

export function ReceiptEditor() {
  const { pos } = usePos();
  const [s, set] = useState<Settings>(() => ({ ...pos.settings, receipt: templateOf(pos.settings) }));
  const [example] = useState(() => sample(pos.me.name));
  const t = templateOf(s);
  const tpl = (v: Partial<Template>) => set((old) => ({ ...old, receipt: { ...templateOf(old), ...v } }));
  const text = (k: 'store_name' | 'tagline' | 'address' | 'phone' | 'footer', label: string) => <Field label={label}><input className="input" value={s[k]} onChange={(e) => set({ ...s, [k]: e.target.value })} /></Field>;
  const extra = (k: 'title' | 'whatsapp' | 'contact', label: string, placeholder = '') => <Field label={label}><input className="input" placeholder={placeholder} value={t[k]} onChange={(e) => tpl({ [k]: e.target.value })} /></Field>;
  const seg = <V extends string | number>(label: string, value: V, options: [V, string][], pick: (v: V) => void) => <div className="field"><span>{label}</span>
    <div className="seg">{options.map(([v, name]) => <button type="button" key={v} className={value === v ? 'on' : ''} onClick={() => pick(v)}>{name}</button>)}</div></div>;
  return (
    <div className="editor">
      <div className="stack">
        <div className="card pad"><h2>Logo usaha</h2>
          <div className="logo-pick">{s.logo ? <img src={s.logo} alt="Pratinjau logo" /> : <span className="muted small">Belum ada logo</span>}
            <label className="btn">{s.logo ? 'Ganti Logo' : 'Upload Logo'}<input type="file" hidden aria-label="Upload logo" accept="image/png,image/jpeg,image/webp" onChange={async (e) => {
              const file = e.target.files?.[0]; e.target.value = '';
              if (!file) return;
              try { const logo = await readLogo(file); set((old) => ({ ...old, logo })); } catch (err: any) { toast(err.message, 'error'); } }} /></label>
            {s.logo && <button type="button" className="btn danger" onClick={() => set({ ...s, logo: null })}><Trash2 size={16} /> Hapus Logo</button>}</div>
          <p className="muted small">PNG, JPG, atau WEBP. Berlaku setelah disimpan. Di printer thermal logo tercetak hitam-putih.</p></div>
        <div className="card pad"><h2>Identitas & isi</h2>
          <div className="two">{text('store_name', 'Nama usaha')}{text('tagline', 'Keterangan')}{text('address', 'Alamat')}{text('phone', 'Telepon')}{extra('whatsapp', 'Nomor WhatsApp', '08…')}{extra('contact', 'Kontak lain', 'Instagram, email…')}{extra('title', 'Judul struk', 'mis. STRUK PENJUALAN')}{text('footer', 'Pesan footer')}</div>
          <Field label="Informasi tambahan"><textarea className="input" rows={3} value={t.extra} onChange={(e) => tpl({ extra: e.target.value })} /></Field></div>
        <div className="card pad"><h2>Tata letak</h2>
          <div className="two">{seg('Ukuran kertas', s.paper_mm, [[58, '58 mm'], [80, '80 mm']], (v) => set({ ...s, paper_mm: v as 58 | 80 }))}
            {seg('Ukuran teks', t.font, [['kecil', 'Kecil'], ['sedang', 'Sedang'], ['besar', 'Besar']], (v) => tpl({ font: v as Template['font'] }))}
            {seg('Alignment judul & footer', t.align, [['left', 'Kiri'], ['center', 'Tengah']], (v) => tpl({ align: v as Template['align'] }))}</div>
          <h3>Tampilkan</h3>
          <div className="show-grid">{(Object.keys(SHOW_LABELS) as ShowKey[]).map((k) => <label className="check" key={k}><input type="checkbox" checked={t.show[k]} onChange={(e) => tpl({ show: { ...t.show, [k]: e.target.checked } })} /> {SHOW_LABELS[k]}</label>)}</div></div>
      </div>
      <div className="editor-preview">
        <h2>Live Preview</h2>
        <ReceiptImage receipt={example} settings={s} />
        <div className="printer-buttons">
          <Action run={async () => { await write('receipt_settings', { ...s, logo: s.logo ?? null }); toast('Template struk disimpan'); }}>Simpan</Action>
          <button type="button" className="btn" onClick={() => { if (window.confirm('Kembalikan template ke bawaan? Logo dan identitas usaha tidak berubah.')) { tpl({ ...DEFAULT_TEMPLATE, auto_print: t.auto_print }); set((o) => ({ ...o, footer: 'Terima Kasih' })); toast('Template direset, tekan Simpan untuk menerapkan', 'warn'); } }}>Reset Template</button>
          <Action className="btn" run={() => printReceipt(example, s)}>Test Print</Action>
        </div>
      </div>
    </div>
  );
}
