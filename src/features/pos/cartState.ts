import type { CartLine } from '../../lib/types';

/** `picked` menyimpan data pelanggan terpilih agar langsung tampil sebelum katalog selesai disegarkan. */
export type PickedCustomer = { id: string; name: string; phone?: string };
export type Cart = { lines: CartLine[]; type: 'eceran' | 'grosir'; customer: string | null; picked?: PickedCustomer; discount: number; note: string };
export const EMPTY: Cart = { lines: [], type: 'eceran', customer: null, discount: 0, note: '' };
