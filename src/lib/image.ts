/** Kompres foto sebelum diunggah. */
export async function compress(file: File, max = 1280, quality = 0.75): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Gagal memproses gambar'))), 'image/jpeg', quality));
}

/** Logo struk: PNG/JPG/WEBP diperkecil menjadi PNG berlatar putih, disimpan bersama pengaturan (tersedia offline). */
export async function readLogo(file: File): Promise<string> {
  if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) throw new Error('Format logo harus PNG, JPG, atau WEBP');
  if (file.size > 5 * 1024 * 1024) throw new Error('Ukuran berkas maksimal 5 MB');
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 384 / bmp.width, 240 / bmp.height);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}
