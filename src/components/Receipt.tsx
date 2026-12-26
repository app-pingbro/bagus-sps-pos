import { useEffect, useState } from 'react';
import { Printer, Download, MessageCircle, PlusCircle, FileText, Copy, Share2 } from 'lucide-react';
import type { Receipt, Settings } from '../lib/types';
import { caption, render, templateOf, toBlob } from '../lib/receipt';
import { printDirect, usePrinter } from '../lib/printer';
import { toast } from './ui';

/** Dialog cetak perangkat: mencetak gambar struk yang sama, di luar tata letak halaman. */
async function systemPrint(src: string, mm: number) {
  document.getElementById('print-root')?.remove();
  document.getElementById('print-page')?.remove();
  const st = document.createElement('style'); st.id = 'print-page';
  const root = document.createElement('div'); root.id = 'print-root';
  const img = new Image(); img.src = src; root.appendChild(img); document.body.appendChild(root);
  await img.decode();
  // "auto" bukan ukuran halaman yang sah: tinggi dihitung dari panjang nota supaya tidak terpotong
  const height = Math.ceil((img.naturalHeight / img.naturalWidth) * mm) + 2;
  // tinggi dokumen dikunci sedikit di bawah tinggi halaman agar tidak keluar lembar kosong kedua
  st.textContent = `@page{size:${mm}mm ${height}mm;margin:0}@media print{html,body.print-receipt{height:${height - 1}mm!important;overflow:hidden!important}}`; document.head.appendChild(st);
  // hanya selama mencetak struk; cetak halaman lain (mis. laporan) tidak terpengaruh
  document.body.classList.add('print-receipt');
  window.addEventListener('afterprint', () => { document.body.classList.remove('print-receipt'); root.remove(); st.remove(); }, { once: true });
  window.print();
}

export async function printReceipt(r: Receipt, s: Settings) {
  const direct = await printDirect(await render(r, s, 1), s.paper_mm);
  if (!direct) await systemPrint((await render(r, s)).toDataURL('image/png'), s.paper_mm);
  else toast('Struk dikirim ke printer');
}

const fail = (e: any) => { if (e?.name !== 'AbortError') toast(e.message, 'error'); };

/** Unduh, salin & bagikan struk; tidak memerlukan tampilan struk di layar. */
export function receiptActions(r: Receipt, s: Settings) {
  const mm = s.paper_mm;
  const download = (href: string, name: string) => { const a = document.createElement('a'); a.download = name; a.href = href; a.click(); };
  const png = () => render(r, s).then((c) => download(c.toDataURL('image/png'), `Struk ${r.number}.png`)).catch(fail);
  const pdf = async () => {
    try {
      const { jsPDF } = await import('jspdf');
      const c = await render(r, s), h = (c.height / c.width) * mm;
      const doc = new jsPDF({ unit: 'mm', format: [mm, Math.max(h, mm + 1)] });
      doc.addImage(c.toDataURL('image/png'), 'PNG', 0, 0, mm, h, undefined, 'FAST'); doc.save(`Struk ${r.number}.pdf`);
    } catch (e) { fail(e); }
  };
  // ClipboardItem menerima promise agar izin klik tidak hilang selama gambar dibuat
  const write = () => navigator.clipboard.write([new ClipboardItem({ 'image/png': render(r, s).then(toBlob) })]);
  const copy = () => write().then(() => toast('Gambar struk disalin')).catch(() => toast('Browser ini tidak bisa menyalin gambar. Klik kanan / tekan lama pada struk, atau pakai Unduh Gambar.', 'error'));
  const wa = async () => {
    const phone = (r.phone ?? '').replace(/\D/g, '').replace(/^0/, '62');
    try {
      // ponsel: lembar bagikan dengan gambar; komputer: salin gambar lalu buka WhatsApp
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare) {
        const file = new File([await toBlob(await render(r, s))], `Struk ${r.number}.png`, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) return await navigator.share({ files: [file], title: `Struk ${r.number}` });
      }
      const copied = await write().then(() => true, () => false);
      window.open(`https://wa.me/${phone}${copied ? '' : `?text=${encodeURIComponent(caption(r, s))}`}`, '_blank', 'noopener');
      if (copied) toast('Gambar disalin. Tempel (Ctrl+V) di chat WhatsApp.');
    } catch (e) { fail(e); }
  };
  return { png, pdf, wa, copy };
}

/** Bagikan struk ke aplikasi printer (mis. Eleph-Label) lewat lembar bagikan ponsel. */
function ElephShare({ receipt: r, settings: s }: { receipt: Receipt; settings: Settings }) {
  // berkas disiapkan lebih dulu: iPhone hanya membuka lembar bagikan bila dipanggil langsung dari ketukan
  const [files, setFiles] = useState<{ png: File; pdf: File } | null>(null);
  const key = JSON.stringify([r, s]);
  useEffect(() => {
    let live = true;
    setFiles(null);
    (async () => {
      const c = await render(r, s, 3);
      const { jsPDF } = await import('jspdf');
      const mm = s.paper_mm, h = (c.height / c.width) * mm;
      const doc = new jsPDF({ unit: 'mm', format: [mm, h], orientation: h >= mm ? 'p' : 'l' });
      doc.addImage(c.toDataURL('image/png'), 'PNG', 0, 0, mm, h, undefined, 'FAST');
      const next = { png: new File([await toBlob(c)], `Struk ${r.number}.png`, { type: 'image/png' }), pdf: new File([doc.output('blob')], `Struk ${r.number}.pdf`, { type: 'application/pdf' }) };
      if (live) setFiles(next);
    })().catch(fail);
    return () => { live = false; };
  }, [key]);
  const share = (file: File) => {
    if (!navigator.canShare({ files: [file] })) return toast('Perangkat ini tidak bisa membagikan berkas. Pakai Unduh Gambar.', 'error');
    navigator.share({ files: [file] }).catch(fail);
  };
  return (
    <div className="eleph">
      <button type="button" className="btn block" disabled={!files} onClick={() => share(files!.png)}><Share2 size={18} /> {files ? 'Cetak via Eleph-Label' : 'Menyiapkan…'}</button>
      <button type="button" className="btn block" disabled={!files} onClick={() => share(files!.pdf)}><Share2 size={18} /> Bagikan PDF ke Eleph-Label</button>
      <small className="muted">Pilih Eleph-Label di lembar bagikan. Bila tidak muncul, pilih "Simpan Gambar", lalu buka foto itu dari Eleph-Label.</small>
    </div>
  );
}

const canShareFiles = () => matchMedia('(pointer: coarse)').matches && !!navigator.canShare;

/** Pratinjau: elemen <img> asli, sehingga klik kanan → Simpan gambar dan tekan lama bekerja. */
export function ReceiptImage({ receipt, settings }: { receipt: Receipt; settings: Settings }) {
  const [src, setSrc] = useState('');
  const key = JSON.stringify([receipt, settings]);
  useEffect(() => {
    let live = true;
    render(receipt, settings).then((c) => live && setSrc(c.toDataURL('image/png'))).catch(fail);
    return () => { live = false; };
  }, [key]);
  return <div className={`paper mm${settings.paper_mm}`}>{src ? <img id="receipt" src={src} alt={`Struk ${receipt.number}`} /> : <div className="skeleton" style={{ height: 360, width: '100%' }} />}</div>;
}

const autoPrinted = new Set<string>();

export function ReceiptView({ receipt: r, settings, onNew }: { receipt: Receipt; settings: Settings; onNew?: () => void }) {
  const [mm, setMm] = useState<58 | 80>(settings.paper_mm);
  const s = { ...settings, paper_mm: mm };
  const printer = usePrinter();
  const print = () => printReceipt(r, s).catch(fail);
  // cetak otomatis hanya untuk transaksi yang baru selesai, sekali per nomor
  useEffect(() => {
    if (!onNew || !templateOf(settings).auto_print || autoPrinted.has(r.number)) return;
    autoPrinted.add(r.number); print();
  }, [r.number]);
  const { png, pdf, wa, copy } = receiptActions(r, s);
  return (
    <div className="receipt-layout">
      <ReceiptImage receipt={r} settings={s} />
      <div className="card receipt-actions">
        <div className="field"><span>Ukuran Kertas Thermal</span>
          <div className="seg">{([58, 80] as const).map((v) => <button type="button" key={v} className={mm === v ? 'on' : ''} onClick={() => setMm(v)}>{v} mm</button>)}</div></div>
        <button type="button" className="btn primary block" disabled={printer.busy} onClick={print}><Printer size={18} /> {printer.busy ? 'Mencetak…' : 'Cetak Struk'}</button>
        <small className="muted">{printer.saved ? `Printer: ${printer.saved.name}${printer.connected ? ' (terhubung)' : ''}` : 'Cetak lewat dialog perangkat. Printer thermal diatur di Pengaturan → Printer.'}</small>
        {canShareFiles() && <ElephShare receipt={r} settings={s} />}
        <button type="button" className="btn block" onClick={copy}><Copy size={18} /> Salin Gambar</button>
        <button type="button" className="btn block" onClick={png}><Download size={18} /> Unduh Gambar</button>
        <button type="button" className="btn block" onClick={pdf}><FileText size={18} /> Unduh PDF</button>
        <button type="button" className="btn block" onClick={wa}><MessageCircle size={18} color="#16A34A" /> Bagikan WhatsApp</button>
        {onNew && <button type="button" className="btn dark block" onClick={onNew}><PlusCircle size={18} /> Transaksi Baru</button>}
      </div>
    </div>
  );
}
