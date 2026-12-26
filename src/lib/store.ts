// Penyimpanan lokal (IndexedDB) + SWR + antrean sinkronisasi.
import Dexie, { type Table } from 'dexie';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError, backend, cleanError, expireSession, sessionStamp } from './backend';
import type { Pos, SaleInput, Receipt } from './types';

type Queued = { seq?: number; id: string; userId: string; payload: SaleInput; receipt: Receipt; status: 'pending' | 'review'; error?: string };
class Local extends Dexie {
  kv!: Table<{ key: string; value: any; at: number }, string>;
  outbox!: Table<Queued, number>;
  files!: Table<{ id: string; blob: Blob }, string>;
  constructor() {
    super('bagus-sps');
    this.version(1).stores({ kv: 'key', outbox: '++seq,id,userId,status', files: 'id' });
  }
}
export const local = new Local();
export const getKv = async <T>(key: string) => (await local.kv.get(key))?.value as T | undefined;
export const setKv = (key: string, value: unknown) => local.kv.put({ key, value, at: Date.now() });

let currentUser = '';
export const setCurrentUser = (id: string) => { currentUser = id; memory.clear(); };

// ── status jaringan & antrean ──
type Status = { online: boolean; pending: number; review: number; syncing: boolean; lastSync: number | null };
let status: Status = { online: navigator.onLine, pending: 0, review: 0, syncing: false, lastSync: Number(localStorage.getItem('last-online')) || null };
const listeners = new Set<() => void>();
const setStatus = (p: Partial<Status>) => { status = { ...status, ...p }; listeners.forEach((f) => f()); };
export const useStatus = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => status);
const touchOnline = () => { localStorage.setItem('last-online', String(Date.now())); setStatus({ online: true, lastSync: Date.now() }); };

export async function countQueue() {
  const all = await local.outbox.where('userId').equals(currentUser).toArray();
  setStatus({ pending: all.filter((x) => x.status === 'pending').length, review: all.filter((x) => x.status === 'review').length });
}

// ── SWR: tampilkan cache seketika, segarkan di latar ──
const memory = new Map<string, { data: any; at: number }>();
const refreshers = new Set<() => void>();
export const invalidate = () => { memory.forEach((v) => (v.at = 0)); refreshers.forEach((f) => f()); };

export function useData<T = any>(action: string | null, payload: object = {}, freshMs = 20000) {
  const key = action ? `c:${currentUser}:${action}:${JSON.stringify(payload)}` : '';
  const [state, setState] = useState<{ key: string; data?: T; error?: string; loading: boolean }>(() => ({ key, data: memory.get(key)?.data, loading: !memory.has(key) }));
  const live = useRef(key);
  live.current = key;
  const load = useCallback(async (force = false) => {
    if (!action) return;
    let hit = memory.get(key);
    if (!hit) {
      const saved = await local.kv.get(key);
      if (saved) { hit = { data: saved.value, at: saved.at }; memory.set(key, hit); }
    }
    if (live.current !== key) return;
    if (hit) setState({ key, data: hit.data, loading: false });
    if (hit && !force && Date.now() - hit.at < freshMs) return;
    const stamp = sessionStamp();
    try {
      const data = await (await backend()).read(action, payload);
      if (stamp !== sessionStamp()) return; // sudah keluar: jawaban terlambat tidak boleh mengisi cache lagi
      touchOnline();
      const changed = JSON.stringify(data) !== JSON.stringify(hit?.data);
      const value = changed ? data : hit!.data;
      memory.set(key, { data: value, at: Date.now() });
      await setKv(key, value);
      if (live.current === key) setState({ key, data: value, loading: false });
    } catch (e: any) {
      if (e instanceof ApiError && e.network) setStatus({ online: false });
      else if (/NONAKTIF|AUTH:/.test(e.message)) expireSession(stamp);
      if (live.current === key) setState({ key, data: hit?.data, loading: false, error: cleanError(e.message) });
    }
  }, [key, freshMs]);
  useEffect(() => {
    load();
    const f = () => load();
    refreshers.add(f);
    return () => { refreshers.delete(f); };
  }, [load]);
  // saat key baru saja berganti, jangan tampilkan data milik key lama
  const current = state.key === key ? state : { key, data: memory.get(key)?.data as T | undefined, loading: true, error: undefined };
  // identitasnya tetap, agar efek yang bergantung pada reload tidak jalan di setiap render
  const reload = useCallback(() => load(true), [load]);
  return { ...current, reload };
}

// Permintaan yang putus di tengah jalan bisa saja sudah diterima server. Bila diulang dengan isi sama,
// req_id lama dipakai lagi sehingga server tidak mencatatnya dua kali.
const unsure = new Map<string, { id: string; at: number }>();

/** Tulis yang harus online (selain penjualan). Mengembalikan jawaban server. */
export async function write(action: string, payload: object) {
  const key = currentUser + action + JSON.stringify(payload);
  const prior = unsure.get(key);
  const reqId = prior && Date.now() - prior.at < 600_000 ? prior.id : crypto.randomUUID();
  try {
    const res = await (await backend()).write(action, payload, reqId);
    unsure.delete(key);
    touchOnline();
    invalidate();
    return res;
  } catch (e: any) {
    if (e instanceof ApiError && e.network) { unsure.set(key, { id: reqId, at: Date.now() }); setStatus({ online: false }); throw new Error('Koneksi terputus. Tindakan ini membutuhkan internet; aman untuk dicoba lagi.'); }
    unsure.delete(key);
    throw new Error(cleanError(e.message));
  }
}

export async function saveFile(blob: Blob) {
  const id = `${crypto.randomUUID()}.jpg`;
  await local.files.put({ id, blob });
  return id;
}

// ── antrean penjualan ──
export async function queueSale(payload: SaleInput, receipt: Receipt) {
  await local.outbox.add({ id: payload.id, userId: currentUser, payload, receipt, status: 'pending' });
  // optimistis: kurangi stok di cache supaya katalog langsung berubah
  const key = `c:${currentUser}:pos:{}`;
  const hit = memory.get(key)?.data as Pos | undefined;
  if (hit) {
    const next: Pos = { ...hit, products: hit.products.map((p) => {
      const used = payload.items.reduce((s, i) => { const u = p.units.find((x) => x.id === i.unit_id); return u ? s + i.qty * u.factor : s; }, 0);
      return used && !p.unlimited ? { ...p, stock: Number(p.stock) - used } : p;
    }) };
    memory.set(key, { data: next, at: Date.now() });
    await setKv(key, next);
    refreshers.forEach((f) => f());
  }
  await countQueue();
  sync();
}

/** Transaksi "Perlu Ditinjau" dihapus dari perangkat setelah Owner memprosesnya. */
async function settleReviews(user: string) {
  const held = await local.outbox.where('userId').equals(user).filter((x) => x.status === 'review').toArray();
  if (!held.length || !navigator.onLine) return false;
  try {
    const state = await (await backend()).read('review_status', { ids: held.map((x) => x.id) });
    const done = held.filter((x) => state[x.id] && state[x.id] !== 'open');
    for (const x of done) {
      await local.outbox.delete(x.seq!);
      const ok = state[x.id] === 'accepted';
      window.dispatchEvent(new CustomEvent('toast', { detail: { text: `${x.receipt.number} ${ok ? 'diproses' : 'diabaikan'} oleh Owner`, type: ok ? 'ok' : 'warn', id: Math.random() } }));
    }
    return done.length > 0;
  } catch { return false; /* dicoba lagi pada putaran berikutnya */ }
}

let running: Promise<void> | null = null;
export function sync(): Promise<void> {
  if (!currentUser) return Promise.resolve();
  return (running ??= (async () => {
    const user = currentUser;
    let sent = 0;
    try {
      if (await settleReviews(user)) { await countQueue(); invalidate(); }
      const items = await local.outbox.where('userId').equals(user).filter((x) => x.status === 'pending').sortBy('seq');
      if (!items.length) return;
      setStatus({ syncing: true });
      const api = await backend();
      for (const it of items) {
        if (currentUser !== user) break;
        try {
          for (const p of it.payload.payments) {
            if (!p.proof_file) continue;
            const f = await local.files.get(p.proof_file);
            if (f) p.proof_path = await api.upload('proofs', p.proof_file, f.blob);
          }
          await api.write('sale', it.payload, it.id);
          await local.outbox.delete(it.seq!);
          sent++;
          touchOnline();
        } catch (e: any) {
          if (e instanceof ApiError && e.network) { setStatus({ online: false }); break; }
          // ditolak server: tandai "Perlu Ditinjau", jangan dibuang
          // hanya ditandai bila laporan sampai ke Owner; kalau tidak, dicoba lagi nanti
          try { await api.write('review', { sale: it.payload, reason: cleanError(e.message) }, crypto.randomUUID()); }
          catch { break; }
          await local.outbox.update(it.seq!, { status: 'review', error: cleanError(e.message) });
        }
      }
    } finally {
      running = null;
      setStatus({ syncing: false });
      await countQueue();
      if (sent) { invalidate(); if (status.pending) setTimeout(sync, 0); }
    }
  })());
}

// Server sempat tak terjangkau padahal perangkat terhubung: cek lagi tiap 5 detik agar tombol segera aktif kembali.
setInterval(async () => {
  if (status.online || !navigator.onLine || !currentUser || document.visibilityState !== 'visible') return;
  try { await (await backend()).read('review_status', { ids: [] }); touchOnline(); sync().then(invalidate); } catch { /* masih terputus */ }
}, 5000);
window.addEventListener('online', () => { setStatus({ online: true }); sync().then(invalidate); });
window.addEventListener('offline', () => setStatus({ online: false }));
setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 15000);
