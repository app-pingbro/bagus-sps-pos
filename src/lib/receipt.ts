// Satu-satunya pembuat struk: pratinjau, cetak, printer thermal, gambar, PDF, dan WhatsApp memakai ini.
import type { Receipt, Settings, ShowKey, Template } from './types';
import { amountOf, fDate, fTime, rp } from './format';

export const SHOW_LABELS: Record<ShowKey, string> = { logo: 'Logo usaha', number: 'Nomor transaksi', date: 'Tanggal & waktu', cashier: 'Nama kasir', customer: 'Nama pelanggan', subtotal: 'Subtotal', discount: 'Diskon', total: 'Total', payment: 'Pembayaran', due: 'Sisa tagihan' };
export const DEFAULT_TEMPLATE: Template = { title: '', whatsapp: '', contact: '', extra: '', font: 'sedang', align: 'center', auto_print: false,
  show: Object.fromEntries(Object.keys(SHOW_LABELS).map((k) => [k, true])) as Template['show'] };
export const templateOf = (s: Settings): Template => ({ ...DEFAULT_TEMPLATE, ...s.receipt, show: { ...DEFAULT_TEMPLATE.show, ...s.receipt?.show } });

type Row = [string, string, boolean?];
export function lines(r: Receipt, s: Settings): (Row | '-')[] {
  const { show } = templateOf(s);
  const when = (on: boolean, ...rows: Row[]) => (on ? rows : []);
  const head = [...when(show.number, ['No', r.number]), ...when(show.date, ['Waktu', `${fDate(r.created_at, { day: '2-digit', month: '2-digit', year: 'numeric' })} ${fTime(r.created_at)}`]),
    ...when(show.cashier, ['Kasir', r.cashier]), ...when(show.customer, ['Pelanggan', r.customer])];
  const sums: Row[] = [...when(show.subtotal, ['Subtotal', rp(r.subtotal)]), ...when(show.discount, ['Diskon', rp(r.discount)]), ...when(show.total, ['TOTAL', rp(r.total), true]),
    ...when(show.payment, ['Metode', r.method], ['Dibayar', rp(r.tendered || r.paid)], ...when(r.change > 0, ['Kembalian', rp(r.change), true])),
    ...when(show.due && r.due > 0, ['Sisa Tagihan', rp(r.due), true])];
  return [...head, ...(head.length ? ['-' as const] : []),
    ...r.items.flatMap((i): Row[] => [[i.name, ''], [`${amountOf(i.qty, i.unit_name)} @ ${rp(i.price)}`, rp(i.line_total)]]), '-',
    ...sums, ...(sums.length ? ['-' as const] : [])];
}

function header(s: Settings): [string, boolean?][] {
  const t = templateOf(s);
  return ([[s.store_name, true], [s.tagline], [s.address], [s.phone], [t.whatsapp && `WA: ${t.whatsapp}`], [t.contact]] as [string, boolean?][]).filter(([x]) => x);
}

const loadImage = (src: string) => new Promise<HTMLImageElement | null>((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });

const FEED = 80; // 8 titik = 1 mm

/** Lebar dasar = lebar kepala cetak thermal (384 titik untuk 58mm, 576 untuk 80mm). scale 2 untuk gambar yang tajam. */
export async function render(r: Receipt, s: Settings, scale = 2): Promise<HTMLCanvasElement> {
  const t = templateOf(s);
  const logo = t.show.logo && s.logo ? await loadImage(s.logo) : null;
  await document.fonts?.ready;
  const W = s.paper_mm === 58 ? 384 : 576, pad = 16;
  const fs = (s.paper_mm === 58 ? 18 : 20) + { kecil: -2, sedang: 0, besar: 3 }[t.font], lh = Math.round(fs * 1.5);
  const ops: ((g: CanvasRenderingContext2D) => void)[] = [];
  const m = document.createElement('canvas').getContext('2d')!;
  const font = (bold?: boolean) => `${bold ? 700 : 500} ${fs}px "Source Code Pro", ui-monospace, monospace`;
  // bungkus per kata; kata yang lebih panjang dari baris dipotong
  const wrap = (text: string, max: number, bold?: boolean) => {
    m.font = font(bold);
    const out: string[] = [];
    for (const para of text.split('\n')) {
      let line = '';
      for (let word of para.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (m.measureText(next).width <= max) { line = next; continue; }
        if (line) out.push(line);
        while (word.length > 1 && m.measureText(word).width > max) {
          let n = word.length - 1;
          while (n > 1 && m.measureText(word.slice(0, n)).width > max) n--;
          out.push(word.slice(0, n)); word = word.slice(n);
        }
        line = word;
      }
      out.push(line);
    }
    return out;
  };
  const text = (value: string, x: number, y: number, align: CanvasTextAlign, bold?: boolean) => ops.push((g) => { g.font = font(bold); g.textAlign = align; g.fillText(value, x, y); });
  let y = 12;
  if (logo) {
    const k = Math.min(1, (W * 0.6) / logo.width, 140 / logo.height), w = Math.round(logo.width * k), h = Math.round(logo.height * k), at = y;
    ops.push((g) => g.drawImage(logo, t.align === 'left' ? pad : (W - w) / 2, at, w, h));
    y += h + 10;
  }
  y += fs;
  const block = (value: string, bold?: boolean) => wrap(value, W - pad * 2, bold).forEach((l) => { text(l, t.align === 'left' ? pad : W / 2, y, t.align, bold); y += lh; });
  const rule = () => { const at = y - fs / 2; ops.push((g) => { g.setLineDash([6, 5]); g.beginPath(); g.moveTo(pad, at); g.lineTo(W - pad, at); g.stroke(); }); y += Math.round(lh * 0.6); };
  header(s).forEach(([v, bold]) => block(v, bold));
  if (t.title) block(t.title, true);
  rule();
  for (const l of lines(r, s)) {
    if (l === '-') { rule(); continue; }
    const [a, b, bold] = l;
    m.font = font(bold);
    const bw = b ? m.measureText(b).width : 0, room = W - pad * 2 - (b ? bw + 12 : 0);
    const stacked = room < W * 0.3; // nilai panjang turun ke baris sendiri
    const parts = wrap(a, stacked ? W - pad * 2 : room, bold);
    parts.forEach((p, i) => text(p, pad, y + i * lh, 'left', bold));
    if (stacked) y += lh;
    if (b) text(b, W - pad, y + (parts.length - 1) * lh, 'right', bold);
    y += parts.length * lh;
  }
  if (t.extra) block(t.extra);
  if (s.footer) block(s.footer, true);
  // ruang kosong ±10 mm setelah baris terakhir supaya tidak terpotong saat kertas disobek atau dipotong
  const H = Math.ceil(y - fs + 16) + FEED;
  // Safari iPhone menolak kanvas di atas ±16 juta piksel: nota sangat panjang diperkecil skalanya
  scale = Math.min(scale, Math.sqrt(16_000_000 / (W * H)));
  const c = document.createElement('canvas');
  c.width = Math.round(W * scale); c.height = Math.round(H * scale);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.scale(scale, scale); g.fillStyle = '#000'; g.strokeStyle = '#000';
  ops.forEach((f) => f(g));
  return c;
}

export const toBlob = (c: HTMLCanvasElement) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Gagal membuat gambar struk'))), 'image/png'));

export function caption(r: Receipt, s: Settings) {
  return [...header(s).map(([v], i) => (i ? v : `*${v}*`)), templateOf(s).title, '', ...lines(r, s).map((l) => (l === '-' ? '---' : l[1] ? `${l[0]}: ${l[1]}` : l[0])), templateOf(s).extra, s.footer].filter((x) => x !== undefined).join('\n');
}

export const sample = (cashier: string): Receipt => ({ number: 'BSPS-K1-000123', created_at: new Date().toISOString(), cashier, customer: 'Contoh Pelanggan',
  items: [{ name: 'White MX 2000 1Kg', unit_name: 'pcs', qty: 2, price: 105000, line_total: 210000 }, { name: 'Rakel Karet 30cm', unit_name: 'pcs', qty: 1, price: 45000, line_total: 45000 }],
  subtotal: 255000, discount: 5000, total: 250000, paid: 100000, tendered: 100000, change: 0, due: 150000, method: 'tunai' });
