import { useEffect, useRef, useState } from 'react';
import { Eye, Printer, EllipsisVertical, User } from 'lucide-react';
import { fDate, fTime, qty, rp } from '../../lib/format';
import { METHOD, STATUS, totalQty, type SaleAction, type SaleRow } from './SalesTable';

// Daftar ringkas untuk HP & tablet: satu kartu per transaksi, aksi tambahan di menu titik tiga.
function Item({ s, actions, onOpen }: { s: SaleRow; actions: SaleAction[]; onOpen: () => void }) {
  const [menu, setMenu] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [menu]);
  const items = s.items ?? [];
  const [, method] = METHOD[s.method] ?? [null, s.method];
  const [SIcon, status, tone] = STATUS[s.status] ?? STATUS['Belum Dibayar'];
  const [view, print, ...more] = actions;
  return (
    <li className="card tx" onClick={onOpen}>
      <div className="tx-top">
        <b className="tx-name">{items.length ? items.map((i) => i.name).join(', ') : '—'}</b>
        <span className={`tag-badge ${tone}`}><SIcon size={13} />{status}</span>
      </div>
      <div className="tx-cust">{s.customer}</div>
      <div className="tx-mid">
        <span className="tx-total"><b className="mono">{rp(s.total)}</b>{s.due > 0 && <small className="mono">Sisa {rp(s.due)}</small>}</span>
        <div className="tx-acts" ref={box} onClick={(e) => e.stopPropagation()}>
          {[[view, Eye], [print, Printer]].map(([a, Icon]: any) =>
            <button type="button" key={a.label} className="act" aria-label={`${a.label} ${s.number}`} onClick={a.run}><Icon size={16} /></button>)}
          {more.length > 0 && <button type="button" className="act" aria-label={`Aksi lain ${s.number}`} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><EllipsisVertical size={16} /></button>}
          {menu && <div className="tx-menu card" role="menu">
            {more.map((a) => <button type="button" role="menuitem" key={a.label} className={a.tone} disabled={a.disabled} onClick={() => { setMenu(false); a.run(); }}><a.Icon size={16} /> {a.label}{a.disabled ? ' (perlu internet)' : ''}</button>)}
          </div>}
        </div>
      </div>
      <div className="tx-meta">
        <span>{fDate(s.created_at)} {fTime(s.created_at).replace(' WITA', '')}</span><span title="Kasir"><User size={12} aria-label="Kasir" />{s.cashier}</span>
        <span>{items.length > 1 ? `${items.length} produk · ` : ''}Qty {items.length ? qty(totalQty(s)) : '—'}</span><span>{method}</span>
      </div>
    </li>
  );
}

export function SalesList({ rows, actionsFor, onOpen }: { rows: SaleRow[]; actionsFor: (s: SaleRow) => SaleAction[]; onOpen: (id: string) => void }) {
  return <ul className="tx-list">{rows.map((s) => <Item key={s.id} s={s} actions={actionsFor(s)} onOpen={() => onOpen(s.id)} />)}</ul>;
}
