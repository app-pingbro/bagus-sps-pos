import { useEffect, useState } from 'react';
import { Droplets, PaintBucket, Layers, FlaskConical, Wrench, Package } from 'lucide-react';
import { backend } from '../../lib/backend';
import type { Product } from '../../lib/types';

const ICONS: [RegExp, any][] = [[/tinta/i, Droplets], [/screen|frame/i, Layers], [/obat|emulsi|sensit/i, FlaskConical], [/rakel/i, Wrench], [/poly/i, PaintBucket]];

export function Thumb({ p, category }: { p: Product; category: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => { if (p.image_path) backend().then((b) => b.fileUrl('products', p.image_path!)).then(setSrc).catch(() => {}); }, [p.image_path]);
  if (src) return <img src={src} alt="" loading="lazy" />;
  const Icon = ICONS.find(([r]) => r.test(category))?.[1] ?? Package;
  return <Icon size={30} />;
}
