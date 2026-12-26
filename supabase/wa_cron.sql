-- Jalankan di Supabase SETELAH Edge Function wa-send terpasang. Setiap menit, hanya bila ada antrean.
-- Ganti alamat di bawah bila memakai project lain. Aman dijalankan ulang.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('bagus-wa', '* * * * *', $$
  select net.http_post(
    url := 'https://nedexzcjrykpzjkijkhy.supabase.co/functions/v1/wa-send',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select cron_key from app.wa_config where id = 1)),
    body := '{"action":"run"}'::jsonb,
    timeout_milliseconds := 60000)
  where exists(select 1 from app.wa_queue where status in ('antri','diproses'))
$$);
-- Matikan: select cron.unschedule('bagus-wa');
