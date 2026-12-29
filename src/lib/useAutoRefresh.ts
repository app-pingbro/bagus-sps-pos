import { useEffect, useRef } from 'react';

// Transaksi dari perangkat/akun lain muncul tanpa memuat ulang halaman: berkala, saat kembali ke aplikasi, dan saat online lagi.
export function useAutoRefresh(reload: () => void, every = 20000) {
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'visible' && navigator.onLine) latest.current(); };
    const t = setInterval(f, every);
    document.addEventListener('visibilitychange', f); window.addEventListener('focus', f); window.addEventListener('online', f);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', f); window.removeEventListener('focus', f); window.removeEventListener('online', f); };
  }, [every]);
}
