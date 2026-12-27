import { Modal } from '../../components/ui';
import { rp } from '../../lib/format';
import { priceOf } from '../../lib/cart';
import { groupName, pcs, pcsSize } from '../../lib/stock';
import type { Product } from '../../lib/types';
import { UnlimitedBadge } from './UnlimitedBadge';

type Props = { variants: Product[]; type: 'eceran' | 'grosir'; onPick: (p: Product) => void; onClose: () => void };

export function VariantPicker({ variants, type, onPick, onClose }: Props) {
  return (
    <Modal title="Pilih Varian" sub={groupName(variants[0])} onClose={onClose}>
      <div className="variant-list">{variants.map((p) => (
        <button type="button" key={p.id} className="variant-option" onClick={() => onPick(p)}>
          <span className="two-line"><b>{p.variant_name}</b><small className="mono">{p.sku}</small></span>
          <span className="two-line right"><b className="mono">{p.units[0] ? rp(priceOf(p.units[0], type)) : '—'}</b>
            {p.unlimited ? <UnlimitedBadge /> : <small className={Number(p.stock) <= 0 ? 'red' : ''}>Stok: {pcs(p.stock, pcsSize(p))}</small>}</span>
        </button>))}
      </div>
    </Modal>
  );
}
