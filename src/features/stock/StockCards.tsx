import { Boxes, TriangleAlert, PackageX, Coins } from 'lucide-react';
import { useData } from '../../lib/store';
import { rp } from '../../lib/format';

type Summary = { units: number; products: number; low: number; out: number; value: number };

export function StockCards() {
  // dihitung di database; dimuat ulang otomatis setiap ada perubahan data
  const { data } = useData<Summary>('stock_summary');
  const n = (v: number) => v.toLocaleString('id-ID');
  const cards = [
    { tone: 'y', Icon: Boxes, label: 'Total Unit Stok', value: data && `${n(data.units)} pcs`, note: data && `${data.products} produk aktif` },
    { tone: 'a', Icon: TriangleAlert, label: 'Stok Menipis', value: data && `${n(data.low)} produk`, note: 'Di batas minimum atau di bawahnya, belum habis' },
    { tone: 'm', Icon: PackageX, label: 'Stok Habis', value: data && `${n(data.out)} produk`, note: 'Stok 0 pcs atau minus' },
    { tone: 'c', Icon: Coins, label: 'Nilai Stok', value: data && rp(data.value), note: 'Harga modal × stok tersedia' },
  ];
  return (
    <div className="stats">
      {cards.map(({ tone, Icon, label, value, note }) => (
        <div className={`card summary ${tone}`} key={label}>
          <div className="summary-head"><i aria-hidden="true"><Icon size={20} /></i><span>{label}</span></div>
          {data ? <><b className="mono">{value}</b><small>{note}</small></> : <div className="skeleton" style={{ height: 28 }} />}
        </div>))}
    </div>
  );
}
