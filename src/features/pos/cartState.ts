import type { CartLine } from '../../lib/types';

export type Cart = { lines: CartLine[]; type: 'eceran' | 'grosir'; customer: string | null; discount: number; note: string };
export const EMPTY: Cart = { lines: [], type: 'eceran', customer: null, discount: 0, note: '' };
