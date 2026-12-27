import { Infinity as InfinityIcon } from 'lucide-react';

export function UnlimitedBadge({ className = '' }: { className?: string }) {
  return <span className={`badge unl ${className}`}><InfinityIcon size={12} aria-hidden /> Unlimited</span>;
}
