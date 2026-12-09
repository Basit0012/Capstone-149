import { Link } from 'react-router';
import { cn } from '@/lib/cn';

/** A stamped verification seal: one flat brass mark, no gradient. */
export function SealMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn('size-6 text-brand', className)} aria-hidden>
      <circle cx="12" cy="12" r="10.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="1.5 1.6" />
      <path d="M8.6 12.2l2.3 2.3 4.6-4.8" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo({ to = '/', className }: { to?: string; className?: string }) {
  return (
    <Link to={to} className={cn('inline-flex items-center gap-2 text-base font-medium text-ink', className)}>
      <SealMark />
      <span>MetriVerify</span>
    </Link>
  );
}
