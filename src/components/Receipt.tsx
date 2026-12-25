import { useState } from 'react';
import { Printer, Download, MessageCircle, PlusCircle, FileText } from 'lucide-react';
import type { Receipt, Settings } from '../lib/types';
import { amountOf, fDate, fTime, rp } from '../lib/format';

type Row = [string, string, boolean?];
function lines(r: Receipt, s: Settings): (Row | '-')[] {
  return [
    ['No', r.number], ['Waktu', `${fDate(r.created_at, { day: '2-digit', month: '2-digit', year: 'numeric' })} ${fTime(r.created_at)}`], ['Kasir', r.cashier], ['Pelanggan', r.customer], '-',
    ...r.items.flatMap((i): Row[] => [[i.name, ''], [`${amountOf(i.qty, i.unit_name)} @ ${rp(i.price)}`, rp(i.line_total)]]), '-',
    ['Subtotal', rp(r.subtotal)], ['Diskon', rp(r.discount)], ['TOTAL', rp(r.total), true], ['Metode', r.method],
    ['Dibayar', rp(r.tendered || r.paid)], ...(r.change > 0 ? [['Kembalian', rp(r.change), true] as Row] : []), ...(r.due > 0 ? [['Sisa Tagihan', rp(r.due), true] as Row] : []), '-',
  ];
}

/** Gambar struk hitam-putih pada kanvas (untuk unduh PNG / PDF). */
function draw(r: Receipt, s: Settings) {
  const W = s.paper_mm === 58 ? 384 : 576, pad = 20, fs = s.paper_mm === 58 ? 18 : 20, lh = fs * 1.5;
  const c = document.createElement('canvas'); c.width = W; c.height = 4000;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, 4000); g.fillStyle = '#000';
  let y = 40;
  const font = (bold?: boolean) => (g.font = `${bold ? 700 : 400} ${fs}px "Source Code Pro", monospace`);
  const wrap = (t: string, max: number) => { const out: string[] = ['']; t.split(' ').forEach((w) => { const n = (out[out.length - 1] + ' ' + w).trim(); if (g.measureText(n).width > max && out[out.length - 1]) out.push(w); else out[out.length - 1] = n; }); return out; };
  const center = (t: string, bold?: boolean) => { font(bold); g.textAlign = 'center'; wrap(t, W - pad * 2).forEach((l) => { g.fillText(l, W / 2, y); y += lh; }); };
  center(s.store_name, true); center(s.tagline); center(s.address); if (s.phone) center(s.phone);
  const rule = () => { g.setLineDash([6, 5]); g.beginPath(); g.moveTo(pad, y - fs / 2); g.lineTo(W - pad, y - fs / 2); g.stroke(); y += lh * 0.6; };
  rule();
  for (const l of lines(r, s)) {
    if (l === '-') { rule(); continue; }
    const [a, b, bold] = l; font(bold);
    const room = W - pad * 2 - (b ? g.measureText(b).width + 12 : 0);
    const parts = wrap(a, room);
    g.textAlign = 'left'; parts.forEach((p, i) => g.fillText(p, pad, y + i * lh));
    g.textAlign = 'right'; g.fillText(b, W - pad, y + (parts.length - 1) * lh);
    y += parts.length * lh;
  }
  center(s.footer, true);
  const out = document.createElement('canvas'); out.width = W; out.height = y + 10;
  out.getContext('2d')!.drawImage(c, 0, 0);
  return out;
}

/** Unduh & bagikan struk; tidak memerlukan tampilan struk di layar. */
export function receiptActions(r: Receipt, s: Settings) {
  const mm = s.paper_mm;
  const png = () => { const a = document.createElement('a'); a.download = `Struk ${r.number}.png`; a.href = draw(r, s).toDataURL('image/png'); a.click(); };
  const pdf = async () => {
    const { jsPDF } = await import('jspdf');
    const c = draw(r, s), h = (c.height / c.width) * mm;
    const doc = new jsPDF({ unit: 'mm', format: [mm, Math.max(h, mm + 1)] });
    doc.addImage(c.toDataURL('image/png'), 'PNG', 0, 0, mm, h); doc.save(`Struk ${r.number}.pdf`);
  };
  const wa = () => {
    const phone = (r.phone ?? '').replace(/\D/g, '').replace(/^0/, '62');
    const text = [`*${s.store_name}*`, `Struk ${r.number}`, `${fDate(r.created_at)} ${fTime(r.created_at)}`, '', ...r.items.map((i) => `${i.name} — ${amountOf(i.qty, i.unit_name)} = ${rp(i.line_total)}`), '', `Total: ${rp(r.total)}`, `Dibayar: ${rp(r.paid)}`, ...(r.due > 0 ? [`Sisa tagihan: ${rp(r.due)}`] : []), '', s.footer].join('\n');
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };
  return { png, pdf, wa };
}

export function ReceiptView({ receipt: r, settings, onNew }: { receipt: Receipt; settings: Settings; onNew?: () => void }) {
  const [mm, setMm] = useState<58 | 80>(settings.paper_mm);
  const s = { ...settings, paper_mm: mm };
  const print = () => {
    document.getElementById('print-page')?.remove();
    const st = document.createElement('style'); st.id = 'print-page';
    st.textContent = `@page{size:${mm}mm auto;margin:0}`; document.head.appendChild(st);
    window.print();
  };
  const { png, pdf, wa } = receiptActions(r, s);
  return (
    <div className="receipt-layout">
      <div className={`paper mm${mm}`} id="receipt">
        <img src="/icon.svg" alt="" width="40" height="40" />
        <b>{s.store_name}</b><span>{s.tagline}</span><span>{s.address}</span>{s.phone && <span>{s.phone}</span>}
        <hr />
        {lines(r, s).map((l, i) => l === '-' ? <hr key={i} /> : <div key={i} className={`r-row ${l[2] ? 'bold' : ''}`}><span>{l[0]}</span><span>{l[1]}</span></div>)}
        <b>{s.footer}</b>
      </div>
      <div className="card receipt-actions">
        <div className="field"><span>Ukuran Kertas Thermal</span>
          <div className="seg">{([58, 80] as const).map((v) => <button type="button" key={v} className={mm === v ? 'on' : ''} onClick={() => setMm(v)}>{v} mm</button>)}</div></div>
        <button type="button" className="btn primary block" onClick={print}><Printer size={18} /> Cetak Struk</button>
        <button type="button" className="btn block" onClick={png}><Download size={18} /> Unduh Gambar</button>
        <button type="button" className="btn block" onClick={pdf}><FileText size={18} /> Unduh PDF</button>
        <button type="button" className="btn block" onClick={wa}><MessageCircle size={18} color="#16A34A" /> Bagikan WhatsApp</button>
        {onNew && <button type="button" className="btn dark block" onClick={onNew}><PlusCircle size={18} /> Transaksi Baru</button>}
      </div>
    </div>
  );
}
