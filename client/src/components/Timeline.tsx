import { formatDateTime, statusLabel } from '@/lib/format';
import type { StatusHistoryEntry } from '@/lib/types';
import { StatusBadge } from './ui/badge';

export function Timeline({ entries }: { entries: StatusHistoryEntry[] }) {
  return (
    <ol className="relative space-y-5 border-l border-line pl-5">
      {entries.map((h, i) => (
        <li key={i} className="relative">
          <span className="absolute -left-[25px] top-1.5 size-2.5 rounded-full border-2 border-surface bg-brand-solid ring-1 ring-brand/30" aria-hidden />
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={h.toStatus} />
            {h.attemptNo > 1 && <span className="text-xs text-ink-3">Attempt {h.attemptNo}</span>}
          </div>
          <p className="mt-1 text-xs text-ink-3">
            {formatDateTime(h.at)}
            {h.actorName && ` · ${h.actorName}`}
            {h.fromStatus && <span className="sr-only"> (from {statusLabel(h.fromStatus)})</span>}
          </p>
          {h.reason && <p className="mt-1.5 rounded-md bg-subtle px-3 py-2 text-sm text-ink-2">{h.reason}</p>}
        </li>
      ))}
    </ol>
  );
}
