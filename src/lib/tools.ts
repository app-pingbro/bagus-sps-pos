import { ApiError, backend, cleanError } from './backend';

/** Saldo awal dan impor pelanggan: online saja, tidak masuk antrean offline. */
export async function tools<T = any>(action: string, payload: object = {}): Promise<T> {
  try { return await (await backend()).tools(action, payload); }
  catch (e: any) { throw new ApiError(cleanError(e.message)); }
}
