// Printer thermal ESC/POS. Sambungan disimpan per perangkat karena Bluetooth melekat pada perangkat.
import { useSyncExternalStore } from 'react';

export type Method = 'ble' | 'serial' | 'rawbt' | 'system';
export const METHODS: Record<Method, { label: string; hint: string }> = {
  ble: { label: 'Bluetooth (BLE)', hint: 'Chrome/Edge di Android atau komputer. Hanya printer yang mendukung Bluetooth Low Energy.' },
  serial: { label: 'Bluetooth klasik / Port serial', hint: 'Chrome/Edge di komputer. Pasangkan dulu printer di pengaturan Bluetooth komputer.' },
  rawbt: { label: 'Aplikasi bridge RawBT (Android)', hint: 'Pasang aplikasi RawBT, hubungkan printer di aplikasi itu, lalu cetak dari sini.' },
  system: { label: 'Dialog cetak perangkat', hint: 'Untuk semua perangkat (termasuk iPhone) bila printer sudah dikenali sistem.' },
};
const nav = () => navigator as any;
export const supported = (m: Method) => (m === 'ble' ? !!nav().bluetooth : m === 'serial' ? !!nav().serial : m === 'rawbt' ? /android/i.test(navigator.userAgent) : true);

// Layanan BLE yang umum pada printer struk; printer dengan UUID lain akan ditolak dengan pesan jelas.
const SERVICES = ['000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', '49535343-fe7d-4ae5-8fa9-9fafd205e455', '0000ff00-0000-1000-8000-00805f9b34fb', '0000ffe0-0000-1000-8000-00805f9b34fb'];

type Saved = { method: Method; name: string; id?: string };
export type PrinterState = { saved: Saved | null; connected: boolean; busy: boolean };
const KEY = 'bagus-printer';
const load = (): Saved | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } };
let state: PrinterState = { saved: load(), connected: false, busy: false };
const listeners = new Set<() => void>();
const set = (p: Partial<PrinterState>) => { state = { ...state, ...p }; listeners.forEach((f) => f()); };
export const usePrinter = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => state);
const remember = (saved: Saved | null) => { try { if (saved) localStorage.setItem(KEY, JSON.stringify(saved)); else localStorage.removeItem(KEY); } catch { /* tetap jalan */ } set({ saved }); };

let send: ((data: Uint8Array) => Promise<void>) | null = null;
let close: (() => Promise<void> | void) | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function openBle(device: any) {
  const server = await device.gatt.connect();
  let target: any = null;
  for (const service of await server.getPrimaryServices()) {
    target = (await service.getCharacteristics()).find((c: any) => c.properties.write || c.properties.writeWithoutResponse) ?? null;
    if (target) break;
  }
  if (!target) { device.gatt.disconnect(); throw new Error('Printer ini tidak menyediakan jalur cetak BLE yang dikenali. Coba metode lain.'); }
  device.ongattserverdisconnected = () => { send = null; set({ connected: false }); };
  send = async (data) => {
    for (let i = 0; i < data.length; i += 100) {
      const part = data.slice(i, i + 100);
      if (target.properties.write) await target.writeValueWithResponse(part);
      else { await target.writeValueWithoutResponse(part); await sleep(20); }
    }
  };
  close = () => device.gatt.disconnect();
}

async function openSerial(port: any) {
  await port.open({ baudRate: 9600 });
  send = async (data) => { const w = port.writable.getWriter(); try { await w.write(data); } finally { w.releaseLock(); } };
  close = () => port.close();
}

/** Pilih Printer: membuka daftar perangkat milik browser. Harus dipanggil dari klik. */
export async function choose(method: Method) {
  if (!supported(method)) throw new Error(`${METHODS[method].label} tidak didukung di browser/perangkat ini`);
  await disconnect();
  set({ busy: true });
  try {
    if (method === 'ble') {
      const device = await nav().bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES });
      await openBle(device); remember({ method, name: device.name || 'Printer BLE', id: device.id });
    } else if (method === 'serial') {
      const port = await nav().serial.requestPort({ allowedBluetoothServiceClassIds: ['00001101-0000-1000-8000-00805f9b34fb'] });
      await openSerial(port); remember({ method, name: 'Printer serial/Bluetooth' });
    } else remember({ method, name: METHODS[method].label });
    set({ connected: true });
  } finally { set({ busy: false }); }
}

/** Hubungkan Printer: menyambung ulang printer yang sudah pernah dipilih. */
export async function connect() {
  const saved = state.saved;
  if (!saved) throw new Error('Pilih printer terlebih dahulu');
  if (send || saved.method === 'rawbt' || saved.method === 'system') return set({ connected: true });
  set({ busy: true });
  try {
    if (saved.method === 'ble') {
      const device = (await nav().bluetooth?.getDevices?.())?.find((d: any) => d.id === saved.id);
      if (!device) throw new Error('Browser meminta printer dipilih ulang: tekan Pilih Printer');
      await openBle(device);
    } else {
      const port = (await nav().serial?.getPorts())?.[0];
      if (!port) throw new Error('Tekan Pilih Printer untuk mengizinkan port');
      await openSerial(port);
    }
    set({ connected: true });
  } finally { set({ busy: false }); }
}

export async function disconnect() {
  try { await close?.(); } catch { /* sudah terputus */ }
  send = null; close = null; set({ connected: false });
}
export async function forget() { await disconnect(); remember(null); }

/** Gambar struk → perintah raster ESC/POS (GS v 0), dikirim per potongan 128 baris. */
export function escpos(c: HTMLCanvasElement, cut: boolean): Uint8Array {
  const { width, height } = c, bytes = Math.ceil(width / 8);
  const px = c.getContext('2d')!.getImageData(0, 0, width, height).data;
  const out: number[] = [0x1b, 0x40];
  for (let top = 0; top < height; top += 128) {
    const rows = Math.min(128, height - top);
    out.push(0x1d, 0x76, 0x30, 0, bytes & 255, bytes >> 8, rows & 255, rows >> 8);
    for (let y = top; y < top + rows; y++) for (let x = 0; x < bytes; x++) {
      let b = 0;
      for (let bit = 0; bit < 8; bit++) {
        const i = (y * width + x * 8 + bit) * 4;
        if (x * 8 + bit < width && px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11 < 170) b |= 0x80 >> bit;
      }
      out.push(b);
    }
  }
  out.push(0x1b, 0x64, 4);
  if (cut) out.push(0x1d, 0x56, 66, 0);
  return new Uint8Array(out);
}

/** Cetak lewat printer tersimpan. Mengembalikan false bila harus memakai dialog cetak perangkat. */
export async function printDirect(canvas: HTMLCanvasElement, mm: 58 | 80): Promise<boolean> {
  const method = state.saved?.method;
  if (!method || method === 'system') return false;
  const data = escpos(canvas, mm === 80);
  if (method === 'rawbt') {
    let bin = '';
    for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
    window.location.href = `rawbt:base64,${btoa(bin)}`;
    return true;
  }
  if (!send) await connect();
  set({ busy: true });
  try { await send!(data); } catch (e: any) { await disconnect(); throw new Error(`Gagal mengirim ke printer: ${e.message}`); } finally { set({ busy: false }); }
  return true;
}
