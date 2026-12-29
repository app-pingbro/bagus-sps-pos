# BAGUS SPS — POS & Business Management System

React + TypeScript (PWA, offline-first) · Supabase · Vercel

## Coba tanpa server (mode demo)
    npm install
    npm run dev
Tanpa berkas `.env`, aplikasi berjalan dengan data contoh yang tersimpan di browser (masuk sebagai Owner, Admin, atau Kasir).
Mode demo memakai SQL yang sama dengan produksi. Jangan dipakai untuk transaksi asli.

## Memasang untuk toko

### 1. Supabase
1. Buat proyek baru (region Singapore). Untuk operasional, PRD menyarankan paket Pro.
2. Authentication → Sign In / Providers: **matikan** "Allow new users to sign up".
3. SQL Editor: jalankan berurutan `supabase/migrations/0001` sampai `0020`. Berkas `demo_*.sql` **jangan** dijalankan.
4. Authentication → Users → Add user (centang Auto Confirm) untuk email Owner.
5. Ganti email di `supabase/bootstrap_owner.sql`, lalu jalankan di SQL Editor.
6. Edge Functions: deploy `manage-users` (`npx supabase functions deploy manage-users --project-ref <ref>`).

### 2. Vercel
1. Unggah folder ini ke repository Git, lalu Import di Vercel (atau `npx vercel --prod`).
2. Isi Environment Variables: `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY`, lalu deploy ulang.
   Bila keduanya kosong, situs berjalan dalam mode demo.
3. Paket Hobby Vercel tidak untuk pemakaian komersial — gunakan Pro.

### 3. Data awal (Owner)
Pengaturan → Toko (alamat, batas diskon, DP minimum) → Pengguna → Impor Produk.
Cashflow → Catat Kas → Saldo awal untuk Kas, Bank, dan QRIS.
Piutang dan hutang lama belum punya impor; catat sebelum mulai dipakai atau minta ditambahkan.

## Sebelum dipakai sungguhan
- [ ] Uji printer 58 mm / 80 mm di perangkat asli (cetak lewat dialog cetak browser)
- [ ] Uji offline: matikan internet, jual, tutup aplikasi, buka lagi, sambungkan
- [ ] Uji dua perangkat menjual barang yang sama
- [ ] Uji pulihkan cadangan database
- [ ] Ganti `public/icon.svg`, `icon-192.png`, `icon-512.png` dengan logo asli

## Uji otomatis
    npm test      # aturan bisnis & hak akses di database
    npm run build

## Struktur
    supabase/migrations  skema, logika transaksi (api_write), bacaan per layar (api_read)
    src/lib/store.ts     cache perangkat (SWR) dan antrean offline
    src/pages            satu berkas per menu

## Belum termasuk
- Cetak langsung lewat kabel USB (ESC/POS). Bluetooth LE sudah ada, tetapi belum diuji di printer toko
- Realtime: persetujuan diperiksa berkala (4–8 detik)

## Notifikasi invoice WhatsApp (Fonnte)

1. SQL Editor: jalankan `supabase/migrations/0014_wa_invoice.sql`.
2. Edge Functions: buat fungsi `wa-send` dari `supabase/functions/wa-send/index.ts`, matikan "Verify JWT".
3. Edge Functions → Secrets: tambah `FONNTE_TOKEN` (token perangkat dari fonnte.com). Jangan disimpan di GitHub atau Vercel.
4. SQL Editor: jalankan `supabase/wa_cron.sql`.
5. Aplikasi: Pengaturan → WhatsApp → Cek Perangkat, Kirim Tes, lalu aktifkan.

## Stok Unlimited & tampilan HP

Bila database sudah terpasang sampai `0014`, jalankan juga `supabase/migrations/0015_unlimited_single.sql` di SQL Editor (aman diulang).

## Saldo awal & impor customer

Jalankan `supabase/migrations/0016_saldo_awal_import_pelanggan.sql` di SQL Editor (aman diulang; butuh `0014` dan `0015`).

## Modal varian bisa diubah

Jalankan `supabase/migrations/0017_modal_varian.sql` di SQL Editor (aman diulang; butuh `0015`).

## Urutan varian

Jalankan `supabase/migrations/0018_urutan_varian.sql` di SQL Editor (aman diulang; sudah mencakup `0017`).

## Rekap Penjualan bersama (0019)

Jalankan `supabase/migrations/0019_rekap_bersama.sql` di SQL Editor (aman diulang; hanya mengganti fungsi baca, data tidak berubah).

- Semua akun aktif (Owner, Admin, Kasir) melihat transaksi yang sama. Profit tetap hanya Owner / Admin berizin.
- Kasir boleh melihat dan mencetak semua transaksi; pelunasan, retur, batal, dan kirim invoice hanya untuk transaksinya sendiri.
- Foto bukti transfer milik akun lain hanya bisa dibuka Owner/Admin.
- Transaksi offline baru terlihat oleh akun lain setelah perangkat pembuatnya mengirimkannya.

## Stok di Ubah Produk (0020)

Jalankan `supabase/migrations/0020_stok_ubah_produk.sql` di SQL Editor (aman diulang; butuh `0018`).

- Owner/Admin bisa mengubah stok produk biasa dan tiap varian dari formulir Ubah Produk.
- Tiap perubahan tercatat sebagai pergerakan `penyesuaian` (catatan "Ubah Produk") dan di log audit.
- Bila stok berubah saat formulir terbuka, simpan ditolak agar penjualan terbaru tidak tertimpa.
