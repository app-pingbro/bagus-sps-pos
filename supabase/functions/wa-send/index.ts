// Pengirim antrean WhatsApp (Fonnte). Token hanya ada di Secrets server: FONNTE_TOKEN.
// "Verify JWT" dimatikan; hak akses diperiksa di sini: kunci cron, atau akun Owner.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-key",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fonnte(path: string, data: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(data)) form.append(k, v);
  const res = await fetch(`https://api.fonnte.com${path}`, {
    method: "POST", headers: { Authorization: Deno.env.get("FONNTE_TOKEN")! }, body: form,
    signal: AbortSignal.timeout(20000),
  });
  return await res.json();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));

  const key = req.headers.get("x-cron-key");
  const cron = !!key && (await admin.rpc("wa_check_key", { p_key: key })).data === true;
  if (!cron) {
    const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    if ((await caller.rpc("my_role")).data !== "owner") return reply({ error: "Hanya Owner" }, 403);
  }
  if (!Deno.env.get("FONNTE_TOKEN")) return reply({ error: "FONNTE_TOKEN belum diisi di Supabase → Edge Functions → Secrets" }, 400);

  try {
    if (body.action === "device") {
      const d = await fonnte("/device", {});
      return d.status ? reply({ device: d.device, status: d.device_status, package: d.package, quota: d.quota, expired: d.expired })
        : reply({ error: d.reason ?? "Token ditolak Fonnte" }, 400);
    }
    if (body.action === "test") {
      const d = await fonnte("/send", { target: String(body.target ?? ""), message: "Tes notifikasi WhatsApp BAGUS SPS berhasil.", countryCode: "62" });
      return d.status ? reply({ ok: true }) : reply({ error: d.reason ?? "Ditolak Fonnte" }, 400);
    }
  } catch (e) {
    return reply({ error: `Koneksi Fonnte gagal: ${(e as Error).message}` }, 502);
  }

  const { data: rows, error } = await admin.rpc("wa_claim", { p_limit: 10 });
  if (error) return reply({ error: error.message }, 500);
  let sent = 0;
  for (const [i, m] of (rows as { id: string; phone: string; message: string }[]).entries()) {
    if (i) await sleep(3000); // jeda antar pesan agar tidak dianggap spam
    let ok = false, note = "", retry = false;
    try {
      const d = await fonnte("/send", { target: m.phone, message: m.message, countryCode: "62" });
      ok = !!d.status; note = ok ? d.detail ?? "Diterima Fonnte" : d.reason ?? "Ditolak Fonnte";
      retry = !ok; // ditolak = belum terkirim, aman dicoba lagi
    } catch (e) {
      note = `Tidak ada jawaban Fonnte (${(e as Error).message}). Cek di WhatsApp sebelum kirim ulang.`;
    }
    if (ok) sent++;
    await admin.rpc("wa_report", { p_id: m.id, p_ok: ok, p_response: note, p_retry: retry });
  }
  return reply({ ok: true, sent, total: (rows as unknown[]).length });
});
