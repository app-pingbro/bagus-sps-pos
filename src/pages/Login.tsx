import { useState } from 'react';
import { ArrowRight, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { backend, isDemo, type User } from '../lib/backend';
import { useStatus } from '../lib/store';
import { toast } from '../components/ui';

export default function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const { online } = useStatus();
  const go = async (mail: string) => {
    setBusy(true);
    try { onLogin(await (await backend()).signIn(mail.trim(), password)); }
    catch (e: any) { toast(e.message, 'error'); setBusy(false); }
  };
  return (
    <main className="login">
      <div className="login-card">
        <div className="stripes"><i /><i /><i /></div>
        <div className="brand"><img src="/icon.svg" alt="" width="44" height="44" /><div><b>BAGUS SPS</b><small>Business Management System</small></div></div>
        <h1>Masuk</h1><p className="muted">Masuk dengan akun toko Anda untuk memulai operasional.</p>
        <span className="pill"><i className={online ? 'dot on' : 'dot'} />{online ? 'Online' : 'Offline'} · WITA</span>
        {isDemo ? <>
          <div className="alert amber">Mode demo: data contoh tersimpan hanya di browser ini.</div>
          {[['owner@demo.id', 'Owner'], ['admin@demo.id', 'Admin'], ['kasir@demo.id', 'Kasir']].map(([m, label]) => <button type="button" key={m} disabled={busy} className="btn primary block lg" onClick={() => go(m)}>Masuk sebagai {label}</button>)}
          {busy && <p className="muted">Menyiapkan data contoh…</p>}
        </> : <form onSubmit={(e) => { e.preventDefault(); go(email); }}>
          <label className="field"><span>Email</span><input className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="field"><span>Kata Sandi</span><span className="pass"><input className="input" type={show ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" aria-label={show ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'} onClick={() => setShow(!show)}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button></span></label>
          <button className="btn primary block lg" disabled={busy || !online}>{busy ? 'Memeriksa…' : <>Masuk <ArrowRight size={18} /></>}</button>
        </form>}
        <hr /><small className="muted"><ShieldCheck size={14} /> Akun dibuat oleh Owner<br />Login pertama wajib online · Sesi offline maksimal 72 jam</small>
      </div>
    </main>
  );
}
