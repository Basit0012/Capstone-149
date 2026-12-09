import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { Link } from 'react-router';
import { useProfile } from '@/auth/AuthProvider';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorAlert, Spinner } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { Pagination } from '@/components/ui/table';
import { api, type Page } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import { useUrlState } from '@/lib/hooks';
import type { Reminder } from '@/lib/types';

const MILESTONE: Record<Reminder['type'], string> = { DAY_30: '30 days before expiry', DAY_15: '15 days before expiry', DAY_0: 'Expiry date' };

export function RemindersPage() {
  const profile = useProfile();
  const qc = useQueryClient();
  const { values, page, set } = useUrlState(['unread'] as const);
  const q = useQuery({
    queryKey: ['reminders', values, page],
    queryFn: () => api.raw<Page<Reminder> & { unreadCount: number }>('GET', `/reminders?${new URLSearchParams({ page: String(page), pageSize: '20', ...(values.unread ? { unread: 'true' } : {}) })}`),
  });
  const markRead = useMutation({
    mutationFn: (ids?: string[]) => api.post('/reminders/read', ids ? { ids } : {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['reminders'] }),
  });

  return (
    <>
      <PageHeader
        title="Reminders"
        description="Certificate expiry reminders at 30 days, 15 days and on the expiry date. Shown here only (no email or SMS yet)."
        actions={
          profile.role === 'merchant' &&
          !!q.data?.unreadCount && (
            <Button variant="secondary" loading={markRead.isPending} onClick={() => markRead.mutate(undefined)}>
              <CheckCheck /> Mark all read
            </Button>
          )
        }
      />
      <Card>
        <div className="flex gap-1 border-b border-line px-4 py-3">
          {[
            ['', 'All'],
            ['true', `Unread${q.data ? ` (${q.data.unreadCount})` : ''}`],
          ].map(([v, label]) => (
            <button
              key={v}
              onClick={() => set({ unread: v })}
              className={cn('rounded-lg px-3 py-1.5 text-sm font-medium', values.unread === v ? 'bg-brand-soft text-brand-ink' : 'text-ink-2 hover:bg-subtle')}
            >
              {label}
            </button>
          ))}
        </div>
        <ErrorAlert error={markRead.error} className="m-4" />
        {q.isPending ? (
          <Spinner />
        ) : q.error ? (
          <div className="p-5"><ErrorAlert error={q.error} /></div>
        ) : q.data.data.length === 0 ? (
          <EmptyState icon={Bell} title={values.unread ? 'No unread reminders' : 'No reminders yet'}>
            Reminders appear here as certificates approach their expiry date.
          </EmptyState>
        ) : (
          <>
            <ul className="divide-y divide-line">
              {q.data.data.map((r) => (
                <li key={r.id} className={cn('flex flex-wrap items-start gap-4 px-5 py-4', !r.readAt && 'bg-brand-soft/30')}>
                  <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', r.readAt ? 'bg-transparent' : 'bg-brand-solid')} aria-label={r.readAt ? undefined : 'Unread'} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium">{MILESTONE[r.type]}</p>
                      {r.certificate && <StatusBadge status={r.certificate.status} />}
                      {r.resolved && <span className="text-xs text-ink-3">Resolved</span>}
                    </div>
                    <p className="mt-1 text-sm text-ink-2">{r.message}</p>
                    {r.certificate && (
                      <p className="mt-1 text-xs text-ink-3">
                        <Link to={`/certificates/${r.certificate.id}`} className="font-mono hover:text-brand">
                          {r.certificate.certificateNumber}
                        </Link>{' '}
                        · {r.certificate.instrumentLabel} · expires {formatDate(r.certificate.expiryDate)}
                      </p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    {r.action === 'applyForReverification' && r.certificate && profile.role === 'merchant' && (
                      <Button asChild size="sm">
                        <Link to={`/instruments/${r.certificate.instrumentId}`}>Apply for reverification</Link>
                      </Button>
                    )}
                    {!r.readAt && profile.role === 'merchant' && (
                      <Button size="sm" variant="ghost" onClick={() => markRead.mutate([r.id])}>
                        Mark read
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <Pagination {...q.data.page} onPage={(p) => set({ page: p })} />
          </>
        )}
      </Card>
    </>
  );
}
