// Dua implementasi: Supabase (produksi) dan demo (Postgres di browser dengan SQL yang sama).
/** Penanda sesi login; jawaban terlambat dari sesi lama tidak boleh mengeluarkan sesi baru. */
export const sessionStamp = () => (localStorage.getItem('user') ? localStorage.getItem('login-at') ?? '0' : null);
export const expireSession = (stamp: string | null) => { if (stamp !== null && stamp === sessionStamp()) window.dispatchEvent(new Event('force-logout')); };

export type User = { id: string; email: string };
export class ApiError extends Error {
  constructor(message: string, public network = false) { super(message); }
}
export interface Backend {
  demo: boolean;
  signIn(email: string, password: string): Promise<User>;
  signOut(): Promise<void>;
  read(action: string, payload?: object): Promise<any>;
  write(action: string, payload: object, reqId: string): Promise<any>;
  upload(bucket: 'products' | 'proofs', path: string, blob: Blob): Promise<string>;
  fileUrl(bucket: 'products' | 'proofs', path: string): Promise<string>;
  manageUser(body: object): Promise<void>;
  /** Notifikasi WhatsApp: pengaturan & antrean (database) dan pengirim (Edge Function). */
  wa(action: string, payload: object): Promise<any>;
  waSend(body: object): Promise<any>;
  /** Saldo awal dan impor pelanggan (online saja). */
  tools(action: string, payload: object): Promise<any>;
}

const env = (import.meta as any).env;
export const isDemo = !env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY;

let instance: Promise<Backend> | null = null;
export function backend(): Promise<Backend> {
  return (instance ??= isDemo
    ? import('./backend.demo').then((m) => m.create())
    : import('./backend.supabase').then((m) => m.create(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY))
  ).catch((e) => { instance = null; throw e; });
}

/** Pesan error database → kalimat untuk pengguna. */
export const cleanError = (m: string) => m.replace(/^(AUTH|AKSES|NONAKTIF|BUTUH_PERSETUJUAN):\s*/, '');
