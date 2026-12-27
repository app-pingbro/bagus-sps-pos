import { createClient } from '@supabase/supabase-js';
import { ApiError, expireSession, sessionStamp, type Backend } from './backend';

export function create(url: string, key: string): Backend {
  const sb = createClient(url, key);
  const rpc = async (fn: string, args: object, timeout: number) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    const stamp = sessionStamp();
    try {
      const { data, error, status } = await sb.rpc(fn, args).abortSignal(ctrl.signal);
      if (error) {
        if ((status === 401 || status === 403) && navigator.onLine && !(await sb.auth.getSession()).data.session) expireSession(stamp);
        // tanpa status / 5xx / 401 = gangguan jaringan atau sesi: antrean dicoba lagi, bukan ditandai gagal
        const retry = !status || status >= 500 || status === 401 || status === 429 || /abort|fetch|network/i.test(error.message);
        throw new ApiError(/abort|fetch|network/i.test(error.message) ? 'Tidak dapat terhubung ke server. Periksa koneksi internet.' : error.message, retry);
      }
      return data;
    } catch (e: any) {
      if (e instanceof ApiError) throw e;
      throw new ApiError('Koneksi terputus', true);
    } finally { clearTimeout(timer); }
  };
  return {
    demo: false,
    async signIn(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new ApiError(error.message.includes('Invalid') ? 'Email atau kata sandi salah' : /fetch|network/i.test(error.message) ? 'Tidak dapat terhubung ke server. Periksa koneksi internet.' : error.message);
      return { id: data.user.id, email };
    },
    async signOut() { await sb.auth.signOut({ scope: 'local' }); },
    read: (action, payload = {}) => rpc('api_read', { action, payload }, 20000),
    write: (action, payload, reqId) => rpc('api_write', { action, payload, req_id: reqId }, 45000),
    async upload(bucket, path, blob) {
      const { data: s } = await sb.auth.getSession();
      const full = bucket === 'proofs' ? `${s.session?.user.id}/${path}` : path;
      const { error } = await sb.storage.from(bucket).upload(full, blob, { contentType: blob.type });
      if (error && !/exists/i.test(error.message)) throw new ApiError(error.message, /fetch|network/i.test(error.message));
      return full;
    },
    async fileUrl(bucket, path) {
      if (bucket === 'products') return sb.storage.from(bucket).getPublicUrl(path).data.publicUrl;
      const { data, error } = await sb.storage.from(bucket).createSignedUrl(path, 300);
      if (error) throw new ApiError(error.message);
      return data.signedUrl;
    },
    wa: (action, payload) => rpc('wa_admin', { action, payload }, 20000),
    tools: (action, payload) => rpc('owner_tools', { action, payload }, 30000),
    async waSend(body) {
      const { data, error } = await sb.functions.invoke('wa-send', { body });
      if (error) {
        const detail = await (error as any).context?.json?.().catch(() => null);
        throw new ApiError(detail?.error ?? 'Pengirim WhatsApp (wa-send) belum terpasang atau tidak dapat dihubungi');
      }
      return data;
    },
    async manageUser(body) {
      const { data, error } = await sb.functions.invoke('manage-users', { body });
      if (error) {
        const detail = await (error as any).context?.json?.().catch(() => null);
        throw new ApiError(detail?.error ?? error.message);
      }
      if (data?.error) throw new ApiError(data.error);
    },
  };
}
