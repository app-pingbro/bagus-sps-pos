/** "2" + "1 kg" → "2 kg"; "6" + "botol 1 L" → "6 × botol 1 L" */
export const amountOf = (n: number, unit: string) => { const v = n.toLocaleString('id-ID', { maximumFractionDigits: 3 }); return /^1 /.test(unit) ? `${v} ${unit.slice(2)}` : /\d/.test(unit) ? `${v} × ${unit}` : `${v} ${unit}`; };
const TZ = 'Asia/Makassar';
export const rp = (n: number | string | null | undefined) => {
  const v = Math.round(Number(n ?? 0));
  return (v < 0 ? '-' : '') + 'Rp' + Math.abs(v).toLocaleString('id-ID');
};
export const qty = (n: number | string) => Number(n).toLocaleString('id-ID', { maximumFractionDigits: 3 });
export const fDate = (d: string | Date, o: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' }) => new Intl.DateTimeFormat('id-ID', { timeZone: TZ, ...o }).format(new Date(d));
export const fDateTime = (d: string | Date) => `${fDate(d)} ${fTime(d)}`;
export const fTime = (d: string | Date) => fDate(d, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).replace('.', ':') + ' WITA';
/** YYYY-MM-DD menurut WITA */
export const day = (d: Date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
export const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const PERIODS = ['Hari Ini', '7 Hari', 'Bulan Ini', 'Bulan Lalu', 'Tahun Ini', 'Khusus'] as const;
export type Period = (typeof PERIODS)[number];
export function range(p: Period, custom?: { from: string; to: string }) {
  const t = day();
  if (p === '7 Hari') return { from: addDays(t, -6), to: t };
  if (p === 'Bulan Ini') return { from: t.slice(0, 8) + '01', to: t };
  if (p === 'Bulan Lalu') { const end = addDays(t.slice(0, 8) + '01', -1); return { from: end.slice(0, 8) + '01', to: end }; }
  if (p === 'Tahun Ini') return { from: t.slice(0, 4) + '-01-01', to: t };
  if (p === 'Khusus' && custom) return custom;
  return { from: t, to: t };
}
