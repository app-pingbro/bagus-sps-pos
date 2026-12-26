import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/** Pill kategori satu baris: geser dengan sentuhan, touchpad, roda mouse, seret, atau tombol panah. */
export function CategoryBar({ items, value, onChange }: { items: { id: string; name: string }[]; value: string; onChange: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef({ on: false, x: 0, left: 0, moved: false });
  const [edge, setEdge] = useState({ over: false, start: true, end: true });

  const measure = () => {
    const el = box.current; if (!el) return;
    // bandingkan dengan lebar seluruh bilah supaya munculnya panah tidak mengubah keputusan bolak-balik
    const over = el.scrollWidth > el.parentElement!.clientWidth + 1;
    const next = { over, start: el.scrollLeft <= 1, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 };
    setEdge((e) => (e.over === next.over && e.start === next.start && e.end === next.end ? e : next));
  };
  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(measure); ro.observe(el);
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) >= Math.abs(e.deltaY) || el.scrollWidth <= el.clientWidth) return; // touchpad sudah menggeser sendiri
      const before = el.scrollLeft;
      el.scrollLeft += e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
      if (el.scrollLeft !== before) e.preventDefault(); // di ujung, halaman tetap bisa digulir
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener('wheel', wheel); };
  }, []);
  useEffect(measure);
  useEffect(() => {
    const el = box.current, on = el?.querySelector<HTMLElement>('.on'); if (!el || !on) return;
    const a = on.getBoundingClientRect(), b = el.getBoundingClientRect();
    if (a.left < b.left) el.scrollBy({ left: a.left - b.left - 8, behavior: 'smooth' });
    else if (a.right > b.right) el.scrollBy({ left: a.right - b.right + 8, behavior: 'smooth' });
  }, [value, edge.over]);

  const step = (dir: number) => box.current!.scrollBy({ left: dir * box.current!.clientWidth * 0.75, behavior: 'smooth' });
  const release = () => { drag.current.on = false; };
  return (
    <div className="catbar">
      {edge.over && <button type="button" className="cat-arrow" aria-label="Kategori sebelumnya" disabled={edge.start} onClick={() => step(-1)}><ChevronLeft size={18} /></button>}
      <div className="chips" ref={box} onScroll={measure} role="group" aria-label="Kategori produk"
        onPointerDown={(e) => { if (e.pointerType === 'mouse' && e.button === 0) drag.current = { on: true, x: e.clientX, left: box.current!.scrollLeft, moved: false }; else drag.current.moved = false; }}
        onPointerMove={(e) => { const d = drag.current; if (!d.on) return; if (!(e.buttons & 1)) return release();
          if (Math.abs(e.clientX - d.x) > 5) d.moved = true; if (d.moved) box.current!.scrollLeft = d.left - (e.clientX - d.x); }}
        onPointerUp={release} onPointerLeave={release}
        onClickCapture={(e) => { if (drag.current.moved) { e.stopPropagation(); drag.current.moved = false; } }}>
        {[{ id: '', name: 'Semua' }, ...items].map((c) => <button type="button" key={c.id} aria-pressed={value === c.id} className={`chip ${value === c.id ? 'on' : ''}`} onClick={() => onChange(c.id)}>{c.name}</button>)}
      </div>
      {edge.over && <button type="button" className="cat-arrow" aria-label="Kategori berikutnya" disabled={edge.end} onClick={() => step(1)}><ChevronRight size={18} /></button>}
    </div>
  );
}
