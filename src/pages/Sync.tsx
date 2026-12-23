import { useEffect, useState } from 'react';
import { liveQuery } from 'dexie';
import { local, sync, useStatus } from '../lib/store';
import { usePos } from '../App';
import { Action, Badge, Table } from '../components/ui';
import { fDateTime, rp } from '../lib/format';

export function useLiveQueue() {
  const { pos } = usePos();
  const [items, set] = useState<any[]>([]);
  useEffect(() => {
    const sub = liveQuery(() => local.outbox.where('userId').equals(pos.me.id).toArray()).subscribe({ next: set });
    return () => sub.unsubscribe();
  }, [pos.me.id]);
  return items;
}

export default function Sync() {
  const items = useLiveQueue();
  const s = useStatus();
  return (
    <div className="stack">
      <div className="card pad"><div className="sum"><span>Koneksi</span><Badge value={s.online ? 'Online' : 'Offline'} tone={s.online ? 'green' : 'red'} /></div>
        <div className="sum"><span>Terakhir terhubung</span><b>{s.lastSync ? fDateTime(new Date(s.lastSync)) : '—'}</b></div>
        <div className="sum"><span>Menunggu dikirim</span><b>{s.pending}</b></div><div className="sum"><span>Perlu ditinjau</span><b>{s.review}</b></div>
        <Action run={async () => { await sync(); }}>Sinkronkan Sekarang</Action></div>
      <div className="card"><Table empty="Semua transaksi sudah terkirim." head={['Nomor', 'Waktu', 'Total', 'Status', 'Keterangan']}
        rows={items.map((x) => ({ key: x.id, cells: [<span className="mono small">{x.receipt.number}</span>, fDateTime(x.receipt.created_at), <span className="mono">{rp(x.receipt.total)}</span>, <Badge value={x.status === 'review' ? 'Perlu Ditinjau' : 'Menunggu Sinkron'} />, x.error ?? '—'] }))} /></div>
    </div>
  );
}
