import { cloneElement, useState, type ReactElement } from 'react';
import { Field } from '../../components/ui';
import { rp } from '../../lib/format';

/** Field dengan tanda wajib dan pesan salah di bawahnya. */
export function Checked({ label, error, required, hint, children }: { label: string; error?: string; required?: boolean; hint?: string; children: ReactElement<any> }) {
  return (
    <div className={`checked ${error ? 'invalid' : ''}`}>
      <Field label={required ? `${label} *` : label} hint={hint}>{cloneElement(children, { 'aria-invalid': error ? true : undefined, 'aria-label': label })}</Field>
      {error && <small className="field-error">{error}</small>}
    </div>
  );
}

type NumberProps = { value: number | null; onChange: (v: number | null) => void; money?: boolean; disabled?: boolean; placeholder?: string; 'aria-invalid'?: boolean; 'aria-label'?: string };

/** Ketik langsung: teks dengan keyboard angka, tanpa panah, saran, atau daftar pilihan. Kosong tetap kosong. */
export function NumberInput({ value, onChange, money, placeholder, ...rest }: NumberProps) {
  const [text, setText] = useState<string | null>(null);
  const shown = value === null ? '' : money ? rp(value) : String(value).replace('.', ',');
  return <input {...rest} className="input mono" type="text" autoComplete="off" inputMode={money ? 'numeric' : 'decimal'} placeholder={placeholder ?? (money ? 'Rp0' : '0')}
    value={money ? shown : text ?? shown} onBlur={() => setText(null)}
    onChange={(e) => {
      if (money) { const d = e.target.value.replace(/\D/g, '').slice(0, 12); return onChange(d ? Number(d) : null); }
      const t = e.target.value.trim();
      if (!/^\d{0,11}([.,]\d{0,3})?$/.test(t)) return;
      setText(t);
      onChange(t === '' || /^[.,]$/.test(t) ? null : Number(t.replace(',', '.')));
    }} />;
}
