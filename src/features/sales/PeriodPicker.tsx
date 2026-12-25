import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Check, ChevronDown } from 'lucide-react';
import { day, fDate, range } from '../../lib/format';

const OPTIONS = ['Hari Ini', '7 Hari Terakhir', 'Bulan Ini', 'Bulan Lalu', 'Tahun Ini', 'Semua Tanggal'] as const;
export type SalesPeriod = { label: (typeof OPTIONS)[number] } | { label: 'Rentang'; from: string; to: string };

export function periodRange(p: SalesPeriod) {
  if (p.label === 'Rentang') return { from: p.from, to: p.to };
  if (p.label === 'Semua Tanggal') return { from: '2000-01-01', to: day() };
  return range(p.label === '7 Hari Terakhir' ? '7 Hari' : p.label);
}
const short = (iso: string) => fDate(iso + 'T12:00:00+08:00');

export function PeriodPicker({ value, onChange }: { value: SalesPeriod; onChange: (p: SalesPeriod) => void }) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [from, setFrom] = useState(day());
  const [to, setTo] = useState(day());
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', esc); };
  }, [open]);
  const pick = (p: SalesPeriod) => { onChange(p); setOpen(false); };
  const text = value.label === 'Rentang' ? `${short(value.from)} – ${short(value.to)}` : value.label;
  return (
    <div className="period" ref={box}>
      <button type="button" className="btn" aria-haspopup="true" aria-expanded={open} onClick={() => { setOpen(!open); setCustom(value.label === 'Rentang'); }}>
        <CalendarDays size={18} /> <span>Periode: {text}</span> <ChevronDown size={16} />
      </button>
      {open && <div className="period-menu card">
        {OPTIONS.map((o) => <button type="button" key={o} className={value.label === o ? 'on' : ''} onClick={() => pick({ label: o })}>{o}{value.label === o && <Check size={16} />}</button>)}
        <button type="button" className={value.label === 'Rentang' ? 'on' : ''} aria-expanded={custom} onClick={() => setCustom(!custom)}>Pilih Rentang Tanggal{value.label === 'Rentang' && <Check size={16} />}</button>
        {custom && <form className="period-custom" onSubmit={(e) => { e.preventDefault(); pick({ label: 'Rentang', from, to }); }}>
          <label className="field"><span>Dari</span><input type="date" className="input" required max={to} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="field"><span>Sampai</span><input type="date" className="input" required min={from} value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <button className="btn primary block" disabled={!from || !to || from > to}>Terapkan</button>
        </form>}
      </div>}
    </div>
  );
}
