import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { statusLabel, statusTone, type Tone } from '@/lib/format';

const tones: Record<Tone, string> = {
  neutral: 'bg-subtle text-ink-2 ring-line-strong',
  info: 'bg-info-soft text-info ring-info/20',
  success: 'bg-ok-soft text-ok ring-ok/20',
  warning: 'bg-warn-soft text-warn ring-warn/25',
  danger: 'bg-bad-soft text-bad ring-bad/20',
  muted: 'bg-subtle text-ink-3 ring-line',
};

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset',
        tones[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

/** Any workflow, certificate or instrument status, with consistent colour and wording. */
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const tone = statusTone(status);
  return (
    <Badge tone={tone} className={className}>
      <span aria-hidden className="size-1.5 rounded-full bg-current opacity-70" />
      {statusLabel(status)}
    </Badge>
  );
}
