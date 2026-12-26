import { ApiError, backend, cleanError } from '../../lib/backend';

/** Semua tindakan WhatsApp online-only: tidak masuk antrean offline. */
export async function wa<T = any>(action: string, payload: object = {}): Promise<T> {
  try { return await (await backend()).wa(action, payload); }
  catch (e: any) { throw new ApiError(cleanError(e.message)); }
}
