import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X, ImageUp } from 'lucide-react';
import { rp } from '../lib/format';
import { backend } from '../lib/backend';

// ── notifikasi singkat ──
export const toast = (text: string, type: 'ok' | 'error' | 'warn' = 'ok') => window.dispatchEvent(new CustomEvent('toast', { detail: { text, type, id: Math.random() } }));
export function Toasts() {
  const [items, set] = useState<{ text: string; type: string; id: number }[]>([]);
  useEffect(() => {
    const f = (e: any) => { set((s) => [...s.slice(-3), e.detail]); setTimeout(() => set((s) => s.filter((x) => x.id !== e.detail.id)), 4500); };
    window.addEventListener('toast', f);
    return () => window.removeEventListener('toast', f);
  }, []);
  return <div className="toasts" role="status" aria-live="polite">{items.map((t) => <div key={t.id} className={`toast ${t.type}`}>{t.text}</div>)}</div>;
}

export function Modal({ title, sub, onClose, children, footer, wide, icon, className = '' }: { title: string; sub?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; icon?: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className={`modal ${wide ? 'wide' : ''} ${className}`} onCancel={(e) => { e.preventDefault(); onClose(); }} aria-label={title}>
      <header>{icon && <span className="modal-icon" aria-hidden="true">{icon}</span>}<div className="modal-title"><h2>{title}</h2>{sub && <div className="mono muted small">{sub}</div>}</div>
        <button type="button" className="btn icon" onClick={onClose} aria-label="Tutup"><X size={18} /></button></header>
      <div className="modal-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </dialog>
  );
}

export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => (
  <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
);

export function Money({ value, onChange, big, ...rest }: { value: number; onChange: (v: number) => void; big?: boolean; disabled?: boolean; autoFocus?: boolean; 'aria-label'?: string }) {
  return <input {...rest} className={`input mono ${big ? 'big' : ''}`} inputMode="numeric" value={rp(value)} onFocus={(e) => e.target.select()}
    onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '').slice(0, 12)))} />;
}

export function Tabs<T extends string>({ items, value, onChange }: { items: readonly T[]; value: T; onChange: (v: T) => void }) {
  return <div className="chips" role="tablist">{items.map((i) => <button type="button" role="tab" aria-selected={i === value} key={i} className={`chip ${i === value ? 'on' : ''}`} onClick={() => onChange(i)}>{i}</button>)}</div>;
}

const TONE: Record<string, string> = { Lunas: 'green', Sebagian: 'cyan', 'Belum Dibayar': 'amber', Dibatalkan: 'red', Diretur: 'pink', Sesuai: 'green', 'Perlu Pemeriksaan': 'red', pending: 'amber', approved: 'green', rejected: 'red', used: 'cyan', 'Menunggu Sinkron': 'amber', 'Perlu Ditinjau': 'red' };
const TEXT: Record<string, string> = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak', used: 'Dipakai' };
export const Badge = ({ value, tone }: { value: string; tone?: string }) => <span className={`badge ${tone ?? TONE[value] ?? 'gray'}`}>{TEXT[value] ?? value}</span>;

type Row = { key: string; cells: ReactNode[]; onClick?: () => void; className?: string; sub?: Row[] };
export function Table({ head, rows, empty = 'Belum ada data.', loading }: { head: string[]; rows: Row[]; empty?: string; loading?: boolean }) {
  const [limit, setLimit] = useState(50);
  if (loading) return <div className="skeleton" style={{ height: 180 }} />;
  if (!rows.length) return <div className="empty">{empty}</div>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.slice(0, limit).flatMap((x) => [x, ...(x.sub ?? [])]).map((r) => (
          <tr key={r.key} className={`${r.onClick ? 'click' : ''} ${r.className ?? ''}`.trim()} onClick={r.onClick} tabIndex={r.onClick ? 0 : undefined} onKeyDown={(e) => { if (r.onClick && e.key === 'Enter') r.onClick(); }}>
            {r.cells.map((c, i) => <td key={i} data-label={head[i]}>{c}</td>)}
          </tr>))}</tbody>
      </table>
      {rows.length > limit && <button type="button" className="btn block" onClick={() => setLimit(limit + 50)}>Tampilkan lagi ({rows.length - limit})</button>}
    </div>
  );
}

export function LoadError({ error, onRetry }: { error?: string; onRetry: () => void }) {
  return <div className="empty">{error ?? 'Data belum tersedia di perangkat ini.'}<br /><button type="button" className="btn" onClick={onRetry}>Coba lagi</button></div>;
}

/** Tombol aksi yang terkunci selama proses, sehingga klik ganda tidak menggandakan transaksi. */
export function Action({ run, children, className = 'btn primary', disabled, title }: { run: () => Promise<unknown>; children: ReactNode; className?: string; disabled?: boolean; title?: string }) {
  const [busy, set] = useState(false);
  const lock = useRef(false);
  return <button type="button" title={title} className={className} disabled={disabled || busy} aria-busy={busy} onClick={async () => {
    if (lock.current) return;
    lock.current = true; set(true);
    try { await run(); } catch (e: any) { toast(e.message, 'error'); } finally { lock.current = false; set(false); }
  }}>{busy ? 'Memproses…' : children}</button>;
}

export function FilePick({ label, hint, onPick, name }: { label: string; hint: string; name?: string; onPick: (f: File) => void }) {
  return (
    <div className="filepick"><ImageUp size={20} /><div><b>{label}</b><small>{name ?? hint}</small></div>
      <label className="btn">Pilih Berkas<input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && onPick(e.target.files[0])} /></label></div>
  );
}

export function ProofLink({ path }: { path?: string | null }) {
  if (!path) return <span className="muted">—</span>;
  return <button type="button" className="link" onClick={async (e) => {
    e.stopPropagation();
    const w = window.open('', '_blank');
    try { const url = await (await backend()).fileUrl('proofs', path); if (url.startsWith('data:')) w!.document.write(`<img src="${url}" style="max-width:100%">`); else w!.location.href = url; }
    catch (err: any) { w?.close(); toast(err.message, 'error'); }
  }}>Lihat</button>;
}
