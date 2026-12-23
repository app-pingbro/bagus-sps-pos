import { useEffect } from 'react';
import { usePos } from '../App';
import { useData, useStatus, write } from '../lib/store';
import { Action, Badge, LoadError, Table, toast } from '../components/ui';
import { fDateTime } from '../lib/format';

export default function Approvals() {
  const { pos } = usePos();
  const owner = pos.me.role === 'owner';
  const { online } = useStatus();
  const { data, loading, error, reload } = useData('approvals', {}, 4000);
  useEffect(() => { const t = setInterval(() => document.visibilityState === 'visible' && reload(), 8000); return () => clearInterval(t); }, [data === undefined]);
  if (!data) return loading ? <div className="skeleton" style={{ height: 200 }} /> : <LoadError error={error} onRetry={reload} />;
  const pending = data.items.filter((a: any) => a.status === 'pending');
  return (
    <div className="stack">
      {data.reviews.map((r: any) => <div className="card pad approval" key={r.id}><div><Badge value="Perlu Ditinjau" /> <b className="mono">{r.number}</b><div className="small">{r.requester} · {fDateTime(r.created_at)}</div><div className="muted">Ditolak saat sinkron: {r.reason}</div></div>
        <div className="row"><Action className="btn" disabled={!online} run={async () => { await write('resolve_review', { id: r.id, accept: false }); toast('Diabaikan'); }}>Abaikan</Action>
          <Action disabled={!online} run={async () => { await write('resolve_review', { id: r.id, accept: true }); toast('Transaksi diproses'); }}>Proses sebagai Owner</Action></div></div>)}
      {!pending.length && !data.reviews.length && <div className="card empty">Tidak ada pengajuan yang menunggu.</div>}
      {pending.map((a: any) => <div className="card pad approval" key={a.id}><div><b>{a.summary}</b><div className="small muted">{a.requester} · {fDateTime(a.created_at)}</div>{a.reason && <div>Alasan: {a.reason}</div>}</div>
        {owner ? <div className="row"><Action className="btn danger" disabled={!online} run={async () => { await write('decide', { id: a.id, approve: false }); toast('Ditolak'); }}>Tolak</Action>
          <Action disabled={!online} run={async () => { await write('decide', { id: a.id, approve: true }); toast('Disetujui'); }}>Setujui</Action></div> : <Badge value="pending" />}</div>)}
      <div className="card"><Table head={['Waktu', 'Pengaju', 'Pengajuan', 'Status']} rows={data.items.filter((a: any) => a.status !== 'pending').map((a: any) => ({ key: a.id, cells: [fDateTime(a.created_at), a.requester, a.summary, <Badge value={a.status} />] }))} empty="Belum ada riwayat." /></div>
    </div>
  );
}
