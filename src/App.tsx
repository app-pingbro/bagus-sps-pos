import { createContext, lazy, Suspense, useContext, useEffect, useState } from 'react';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { LayoutGrid, ShoppingCart, ReceiptText, Boxes, Users, Wallet, ShieldCheck, Settings as Cog, Bell, RefreshCw, LogOut, Menu } from 'lucide-react';
import { backend, isDemo, type User } from './lib/backend';
import { countQueue, getKv, invalidate, local, setCurrentUser, setKv, sync, useData, useStatus, write } from './lib/store';
import { fDate, fTime } from './lib/format';
import { LoadError, Toasts } from './components/ui';
import type { Pos as PosData, Role } from './lib/types';
import Login from './pages/Login';
import PosPage from './pages/Pos';
import Dashboard from './pages/Dashboard';
import Sales from './pages/Sales';
import Sync from './pages/Sync';

const Stock = lazy(() => import('./pages/Stock'));
const Partners = lazy(() => import('./pages/Partners'));
const Finance = lazy(() => import('./pages/Finance'));
const Approvals = lazy(() => import('./pages/Approvals'));
const Notifications = lazy(() => import('./pages/Notifications'));
const SettingsPage = lazy(() => import('./pages/Settings'));

const Ctx = createContext<{ pos: PosData; deviceCode: string }>(null!);
export const usePos = () => useContext(Ctx);

const NAV: { to: string; label: string; icon: any; roles: Role[] }[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutGrid, roles: ['owner', 'admin', 'cashier'] },
  { to: '/kasir', label: 'Kasir', icon: ShoppingCart, roles: ['owner', 'admin', 'cashier'] },
  { to: '/rekap', label: 'Rekap Penjualan', icon: ReceiptText, roles: ['owner', 'admin', 'cashier'] },
  { to: '/stok', label: 'Manajemen Stok', icon: Boxes, roles: ['owner', 'admin'] },
  { to: '/mitra', label: 'Mitra & Pelanggan', icon: Users, roles: ['owner', 'admin', 'cashier'] },
  { to: '/keuangan', label: 'Cashflow & Laporan', icon: Wallet, roles: ['owner', 'admin', 'cashier'] },
  { to: '/persetujuan', label: 'Persetujuan', icon: ShieldCheck, roles: ['owner', 'admin', 'cashier'] },
  { to: '/pengaturan', label: 'Pengaturan', icon: Cog, roles: ['owner', 'admin', 'cashier'] },
];
const TITLES: Record<string, string> = { '/kasir': 'Kasir (POS)', '/notifikasi': 'Notifikasi', '/sinkron': 'Status Sinkronisasi' };
const MAX_OFFLINE = 72 * 3600 * 1000;

const readUser = (): User | null => { try { return JSON.parse(localStorage.getItem('user') ?? 'null'); } catch { return null; } };

export default function App() {
  const [user, setUser] = useState<User | null>(() => { const u = readUser(); if (u) setCurrentUser(u.id); return u; });
  const logout = async () => {
    await Promise.race([write('session', { event: 'logout' }).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
    localStorage.removeItem('user'); localStorage.removeItem('login-at');
    try { await (await backend()).signOut(); } catch { /* tetap keluar di perangkat */ }
    sessionStorage.clear();
    // hapus cache sensitif; antrean & nomor urut dipertahankan
    await local.kv.where('key').startsWith('c:').delete();
    setCurrentUser(''); window.history.replaceState(null, '', '/'); setUser(null);
  };
  useEffect(() => { const f = () => { logout(); }; window.addEventListener('force-logout', f); return () => window.removeEventListener('force-logout', f); }, []);
  const login = (u: User) => {
    localStorage.setItem('user', JSON.stringify(u)); localStorage.setItem('login-at', String(Date.now())); localStorage.setItem('last-online', String(Date.now()));
    setCurrentUser(u.id); setUser(u); invalidate(); write('session', { event: 'login' }).catch(() => {});
  };
  return <BrowserRouter key={user?.id ?? 'keluar'}>{user ? <Shell key={user.id} onLogout={logout} /> : <Login onLogin={login} />}<Toasts /></BrowserRouter>;
}

function Shell({ onLogout }: { onLogout: () => void }) {
  const { data: pos, error, reload } = useData<PosData>('pos', {}, 30000);
  const status = useStatus();
  const [deviceCode, setDevice] = useState('');
  const [menu, setMenu] = useState(false);
  const [now, setNow] = useState(new Date());
  const path = useLocation().pathname;

  useEffect(() => { countQueue().then(sync); const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
  // segarkan katalog saat kembali ke aplikasi dan berkala
  useEffect(() => {
    const f = () => document.visibilityState === 'visible' && reload();
    document.addEventListener('visibilitychange', f);
    const t = setInterval(f, 60000);
    return () => { document.removeEventListener('visibilitychange', f); clearInterval(t); };
  }, [reload]);
  useEffect(() => setMenu(false), [path]);
  // masuk ke Kasir: ambil kategori dan pengaturan terbaru dari server
  useEffect(() => { if (path === '/kasir') reload(); }, [path, reload]);
  useEffect(() => { if (pos) document.documentElement.dataset.theme = pos.me.dark ? 'dark' : 'light'; }, [pos?.me.dark]);
  useEffect(() => {
    (async () => {
      let id = localStorage.getItem('device-id');
      if (!id) { id = crypto.randomUUID(); localStorage.setItem('device-id', id); }
      let code = await getKv<string>('device-code');
      if (!code) {
        try { code = (await write('device', { device_id: id })).code; await setKv('device-code', code); }
        catch { code = 'X' + id.slice(0, 4).toUpperCase(); }
      }
      setDevice(code!);
    })();
    navigator.storage?.persist?.();
  }, []);

  if (!pos) return <div className="splash">{error ? <><LoadError error={error} onRetry={reload} /><button type="button" className="btn" onClick={onLogout}>Keluar</button></> : <><img src="/icon.svg" alt="" width="64" /><p>Menyiapkan data toko…</p></>}</div>;
  if (!status.online && status.lastSync && now.getTime() - status.lastSync > MAX_OFFLINE)
    return <div className="splash"><h2>Sesi offline berakhir</h2><p>Sambungkan internet untuk melanjutkan. Antrean transaksi tetap tersimpan.</p><button type="button" className="btn primary" onClick={reload}>Coba lagi</button></div>;

  const nav = NAV.filter((n) => n.roles.includes(pos.me.role));
  const home = pos.me.role === 'cashier' ? '/kasir' : '/dashboard';
  const title = TITLES[path] ?? (path === '/dashboard' ? `Dashboard ${pos.me.role === 'owner' ? 'Owner' : pos.me.role === 'admin' ? 'Admin' : 'Kasir'}` : nav.find((n) => n.to === path)?.label ?? '');
  const badge = (to: string) => to === '/persetujuan' && pos.approvals_pending > 0 ? <em>{pos.approvals_pending}</em> : null;
  const allowed = (to: string) => nav.some((n) => n.to === to);
  const mobile = [['/kasir', 'Kasir', ShoppingCart], ['/rekap', 'Riwayat', ReceiptText], ['/notifikasi', 'Notifikasi', Bell]] as const;

  return (
    <Ctx.Provider value={{ pos, deviceCode }}>
      <div className="app">
        <aside className={`sidebar ${menu ? 'open' : ''}`}>
          <div className="brand"><img src="/icon.svg" alt="" width="36" height="36" /><div><b>{pos.settings.store_name}</b><small>{pos.settings.address}</small></div></div>
          <nav aria-label="Menu utama">{nav.map((n) => <NavLink key={n.to} to={n.to} title={n.label}><n.icon size={18} /><span>{n.label}</span>{badge(n.to)}</NavLink>)}</nav>
          <div className="me"><div className="avatar">{pos.me.name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</div><div><b>{pos.me.name}</b><small style={{ textTransform: 'capitalize' }}>{pos.me.role} · {deviceCode}</small></div>
            <button type="button" aria-label="Keluar" title="Keluar" onClick={() => (status.pending ? window.confirm(`${status.pending} transaksi belum terkirim. Tetap keluar? Antrean disimpan.`) : true) && onLogout()}><LogOut size={18} /></button></div>
        </aside>
        {menu && <div className="scrim" onClick={() => setMenu(false)} />}
        <div className="main">
          <header className="topbar">
            <img className="m-logo" src="/icon.svg" alt="" width="28" height="28" />
            <h1>{title}</h1><span className="mono small muted date">{fDate(now, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })} · {fTime(now)}</span>
            <Link to="/sinkron" className={`pill ${status.online && !status.pending && !status.review ? 'ok' : ''}`} aria-label="Status sinkronisasi"><i className={status.online ? 'dot on' : 'dot'} />{status.online ? 'Online' : 'Offline'}
              {(status.pending > 0 || status.review > 0) && <span className={`badge ${status.review ? 'red' : 'amber'}`}>{status.pending + status.review} antrean</span>}</Link>
            <button type="button" className="btn icon" aria-label="Segarkan data" onClick={() => { sync().then(() => { invalidate(); reload(); }); }}><RefreshCw size={18} className={status.syncing ? 'spin' : ''} /></button>
            <Link to="/notifikasi" className="btn icon bell" aria-label={`Notifikasi (${pos.notifications.length})`}><Bell size={18} />{pos.notifications.length > 0 && <i />}</Link>
          </header>
          {isDemo && <div className="demo">Mode demo — data contoh, hanya tersimpan di browser ini.</div>}
          <main>
            <Suspense fallback={<div className="skeleton" style={{ height: 240 }} />}>
              <Routes>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/kasir" element={<PosPage />} />
                <Route path="/rekap" element={<Sales />} />
                <Route path="/stok" element={allowed('/stok') ? <Stock /> : <Navigate to={home} replace />} />
                <Route path="/mitra" element={<Partners />} />
                <Route path="/keuangan" element={<Finance />} />
                <Route path="/persetujuan" element={<Approvals />} />
                <Route path="/pengaturan" element={<SettingsPage />} />
                <Route path="/notifikasi" element={<Notifications />} />
                <Route path="/sinkron" element={<Sync />} />
                <Route path="*" element={<Navigate to={home} replace />} />
              </Routes>
            </Suspense>
          </main>
        </div>
        <nav className="bottomnav" aria-label="Menu bawah">{mobile.map(([to, label, Icon]) => <NavLink key={to} to={to}><Icon size={20} /><span>{label}</span></NavLink>)}
          <button type="button" onClick={() => setMenu(true)}><Menu size={20} /><span>Lainnya</span></button></nav>
      </div>
    </Ctx.Provider>
  );
}
