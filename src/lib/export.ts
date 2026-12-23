// Ekspor dimuat hanya saat dipakai agar aplikasi tetap ringan.
import { fDate } from './format';
type Report = { rows: Record<string, any>[]; summary: Record<string, any>; from: string; to: string };
const head = (store: string, title: string, r: Report) => [store, title, `Periode ${fDate(r.from)} – ${fDate(r.to)}`];
const money = (v: any) => (typeof v === 'number' ? v.toLocaleString('id-ID') : String(v ?? ''));

export async function toExcel(store: string, title: string, r: Report) {
  const { default: write } = await import('write-excel-file/browser');
  const cols = Object.keys(r.rows[0] ?? {});
  const cell = (v: any) => v == null ? null : typeof v === 'number' ? { value: v, type: Number, format: '#,##0.###' } : { value: String(v), type: String };
  const data: any[] = [
    ...head(store, title, r).map((t) => [{ value: t, fontWeight: 'bold' }]),
    [],
    ...Object.entries(r.summary).map(([k, v]) => [cell(k), cell(v)]),
    [],
    cols.map((c) => ({ value: c, fontWeight: 'bold', backgroundColor: '#FFD600' })),
    ...r.rows.map((row) => cols.map((c) => cell(row[c]))),
  ];
  await write(data, { columns: cols.map(() => ({ width: 18 })) }).toFile(`${title} ${r.from} ${r.to}.xlsx`);
}

export async function toPdf(store: string, title: string, r: Report) {
  const [{ jsPDF }, { default: table }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const cols = Object.keys(r.rows[0] ?? {});
  const doc = new jsPDF({ orientation: cols.length > 6 ? 'landscape' : 'portrait' });
  head(store, title, r).forEach((t, i) => { doc.setFontSize(i ? 10 : 15); doc.text(t, 14, 15 + i * 6); });
  table(doc, { startY: 34, body: Object.entries(r.summary).map(([k, v]) => [k, money(v)]), theme: 'plain', styles: { fontSize: 9 }, tableWidth: 100 });
  table(doc, { startY: (doc as any).lastAutoTable.finalY + 4, head: [cols], body: r.rows.map((row) => cols.map((c) => money(row[c]))), styles: { fontSize: 7 }, headStyles: { fillColor: [255, 214, 0], textColor: [48, 57, 67] } });
  doc.save(`${title} ${r.from} ${r.to}.pdf`);
}
