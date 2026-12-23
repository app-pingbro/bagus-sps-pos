import { day } from '../../lib/format';
import { getKv, setKv } from '../../lib/store';

export async function nextNumber(device: string) {
  const d = day().slice(2).replaceAll('-', '');
  const key = `seq:${device}:${d}`;
  const n = ((await getKv<number>(key)) ?? 0) + 1;
  await setKv(key, n);
  return `BSPS-${device}-${d}-${String(n).padStart(4, '0')}`;
}
