import { useEffect, useState, type ReactNode } from 'react';
import { backend } from '../../lib/backend';

/** Foto produk; tanpa foto (atau foto gagal dimuat) nama produk menjadi tampilan utama kartu. */
export function CardMedia({ path, name, children }: { path?: string | null; name: string; children?: ReactNode }) {
  const [src, setSrc] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setSrc(undefined); setFailed(false);
    if (path) backend().then((b) => b.fileUrl('products', path)).then((u) => (u ? setSrc(u) : setFailed(true))).catch(() => setFailed(true));
  }, [path]);
  const named = !path || failed;
  return (
    <>
      <div className={`thumb ${named ? 'named' : ''}`}>
        {named ? <b className="thumb-name" title={name}>{name}</b> : src && <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />}
        {children}
      </div>
      {!named && <b>{name}</b>}
    </>
  );
}
