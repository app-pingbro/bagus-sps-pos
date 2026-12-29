import { PGlite } from '@electric-sql/pglite';
import { ApiError, type Backend } from './backend';
import auth from '../../supabase/demo_auth.sql?raw';
import s1 from '../../supabase/migrations/0001_schema.sql?raw';
import s2 from '../../supabase/migrations/0002_write.sql?raw';
import s3 from '../../supabase/migrations/0003_read.sql?raw';
import s5 from '../../supabase/migrations/0005_users.sql?raw';
import s6 from '../../supabase/migrations/0006_sales_summary.sql?raw';
import s7 from '../../supabase/migrations/0007_stock.sql?raw';
import s8 from '../../supabase/migrations/0008_variants.sql?raw';
import s9 from '../../supabase/migrations/0009_unlimited.sql?raw';
import s10 from '../../supabase/migrations/0010_receipt_partners.sql?raw';
import s11 from '../../supabase/migrations/0011_indexes.sql?raw';
import s12 from '../../supabase/migrations/0012_categories.sql?raw';
import s13 from '../../supabase/migrations/0013_credit_approval.sql?raw';
import s14 from '../../supabase/migrations/0014_wa_invoice.sql?raw';
import s15 from '../../supabase/migrations/0015_unlimited_single.sql?raw';
import s16 from '../../supabase/migrations/0016_saldo_awal_import_pelanggan.sql?raw';
import s17 from '../../supabase/migrations/0017_modal_varian.sql?raw';
import s18 from '../../supabase/migrations/0018_urutan_varian.sql?raw';
import s19 from '../../supabase/migrations/0019_rekap_bersama.sql?raw';
import s20 from '../../supabase/migrations/0020_stok_ubah_produk.sql?raw';
import seed from '../../supabase/demo_seed.sql?raw';

export async function create(): Promise<Backend> {
  const db = new PGlite('idb://bagus-demo-v2');
  const ready = await db.query<{ ok: boolean }>("select to_regclass('public.demo_ready') is not null ok");
  if (!ready.rows[0].ok) {
    await db.exec('drop schema if exists app cascade; drop schema if exists auth cascade;');
    await db.exec([auth, s1, s2, s3, s5, s6, s7, s8, s9, s10, s11, s12, s13, s14, s15, s16, s17, s18, s19, s20, seed, 'create table public.demo_ready(x int);'].join('\n;\n'));
  }
  // fungsi dipasang ulang agar demo lama mendapat fungsi baru tanpa kehilangan data
  else await db.exec([s8, s9, s10, s2, s3, s6, s7, s11, s12, s13, s14, s15, s16, s17, s18, s19, s20].join('\n;\n'));
  // satu koneksi: set identitas + panggilan harus berurutan
  let chain: Promise<unknown> = Promise.resolve();
  const call = (sql: string, params: unknown[]) => {
    const run = async () => {
      await db.query("select set_config('app.uid',$1,false)", [localStorage.getItem('demo-uid') ?? '']);
      try { return (await db.query<{ r: any }>(sql, params)).rows[0]?.r; }
      catch (e: any) { throw new ApiError(e.message); }
    };
    const next = chain.then(run, run);
    chain = next.catch(() => {});
    return next;
  };
  const files = new Map<string, string>();
  return {
    demo: true,
    async signIn(email) {
      const r = await db.query<{ id: string }>('select id from app.profiles where email=$1', [email.toLowerCase()]);
      if (!r.rows[0]) throw new ApiError('Akun demo tidak ditemukan');
      localStorage.setItem('demo-uid', r.rows[0].id);
      return { id: r.rows[0].id, email };
    },
    async signOut() { localStorage.removeItem('demo-uid'); },
    read: (a, p = {}) => call('select public.api_read($1,$2::jsonb) r', [a, JSON.stringify(p)]),
    write: (a, p, id) => call('select public.api_write($1,$2::jsonb,$3) r', [a, JSON.stringify(p), id]),
    async upload(_b, path, blob) {
      const url = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(blob); });
      files.set(path, url);
      return _b === 'products' ? url : path;
    },
    async fileUrl(_b, path) { return files.get(path) ?? path; },
    wa: (a, p) => call('select public.wa_admin($1,$2::jsonb) r', [a, JSON.stringify(p)]),
    tools: (a, p) => call('select public.owner_tools($1,$2::jsonb) r', [a, JSON.stringify(p)]),
    async waSend() { throw new ApiError('Mode demo: pesan tidak benar-benar dikirim'); },
    async manageUser(body: any) {
      if (body.action === 'reset') return;
      const id = crypto.randomUUID();
      await db.query('insert into auth.users values($1,$2)', [id, body.email.toLowerCase()]);
      await call('select public.register_profile($1,$2,$3,$4) r', [id, body.full_name, body.email.toLowerCase(), body.role]);
    },
  };
}
