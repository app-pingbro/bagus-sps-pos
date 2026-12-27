// Berkas .xls (Excel 97-2003) dibaca di worker terpisah: berkas rusak atau jahil tidak bisa menyentuh halaman aplikasi.
import { read, utils } from 'xlsx';

self.onmessage = (e: MessageEvent<ArrayBuffer>) => {
  try {
    const book = read(e.data, { type: 'array', sheetRows: 2002, cellFormula: false, cellHTML: false });
    const rows = utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, raw: true, defval: null });
    self.postMessage({ rows });
  } catch { self.postMessage({ error: true }); }
};
