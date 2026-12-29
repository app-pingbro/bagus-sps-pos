import { useSyncExternalStore } from 'react';

export const useMedia = (query: string) => useSyncExternalStore(
  (f) => { const m = window.matchMedia(query); m.addEventListener('change', f); return () => m.removeEventListener('change', f); },
  () => window.matchMedia(query).matches);
