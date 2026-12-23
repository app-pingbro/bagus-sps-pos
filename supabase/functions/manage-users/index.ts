// Membuat akun dan reset kata sandi — hanya Owner. Kunci service_role tetap di server.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const asCaller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: role } = await asCaller.rpc("my_role");
  if (role !== "owner") return reply({ error: "Hanya Owner yang dapat mengelola akun" }, 403);

  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const b = await req.json();
  if (!b.password || String(b.password).length < 8) return reply({ error: "Kata sandi minimal 8 karakter" }, 400);

  if (b.action === "reset") {
    const { error } = await admin.auth.admin.updateUserById(b.id, { password: b.password });
    return error ? reply({ error: error.message }, 400) : reply({ ok: true });
  }
  if (!["admin", "cashier"].includes(b.role)) return reply({ error: "Peran tidak valid" }, 400);
  const { data, error } = await admin.auth.admin.createUser({ email: b.email, password: b.password, email_confirm: true });
  if (error) return reply({ error: error.message }, 400);
  const { error: e2 } = await asCaller.rpc("register_profile", {
    new_id: data.user.id, new_name: b.full_name, new_email: b.email, new_role: b.role,
  });
  if (e2) { await admin.auth.admin.deleteUser(data.user.id); return reply({ error: e2.message }, 400); }
  return reply({ ok: true, id: data.user.id });
});
