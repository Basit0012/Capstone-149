import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Play } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { EmptyState, ErrorAlert, Spinner } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/page';
import { Pagination, Table, Td, Th, Tr } from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useUrlState } from '@/lib/hooks';
import type { AuditEntry, ChatbotFeedbackView, JobStatus } from '@/lib/types';

const ENTITY_TYPES = ['application', 'inspection', 'instrument', 'certificate', 'profile', 'job'];

export function AuditPage() {
  const { values, page, set } = useUrlState(['action', 'entityType', 'from', 'to'] as const);
  const [action, setAction] = useState(values.action);
  const [open, setOpen] = useState<number | null>(null);
  const q = useQuery({ queryKey: ['audit', values, page], queryFn: () => api.list<AuditEntry>('/admin/audit-logs', { ...values, page, pageSize: 50 }) });

  return (
    <>
      <PageHeader title="Audit log" description="Every privileged action, newest first. Entries cannot be edited or deleted." />
      <Card>
        <form
          className="flex flex-wrap items-end gap-3 border-b border-line p-4"
          onSubmit={(e) => {
            e.preventDefault();
            set({ action: action.trim() });
          }}
        >
          <Input aria-label="Action" placeholder="Action, e.g. application. or certificate.revoked" value={action} onChange={(e) => setAction(e.target.value)} className="w-72 font-mono text-xs" />
          <Select aria-label="Record type" value={values.entityType} onChange={(e) => set({ entityType: e.target.value })} className="w-44">
            <option value="">All records</option>
            {ENTITY_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
          <label className="text-xs text-ink-3">
            From
            <Input type="date" value={values.from} onChange={(e) => set({ from: e.target.value })} className="mt-1 w-40" />
          </label>
          <label className="text-xs text-ink-3">
            To
            <Input type="date" value={values.to} onChange={(e) => set({ to: e.target.value })} className="mt-1 w-40" />
          </label>
        </form>
        {q.isPending ? (
          <Spinner />
        ) : q.error ? (
          <div className="p-5"><ErrorAlert error={q.error} /></div>
        ) : q.data.data.length === 0 ? (
          <EmptyState icon={History} title="No entries match" />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>When</Th>
                  <Th>Action</Th>
                  <Th>Actor</Th>
                  <Th className="hidden md:table-cell">Record</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.data.map((e) => (
                  <Fragment key={e.id}>
                    <Tr className="cursor-pointer" onClick={() => setOpen(open === e.id ? null : e.id)}>
                      <Td className="whitespace-nowrap text-xs text-ink-3">{formatDateTime(e.createdAt)}</Td>
                      <Td className="font-mono text-xs">{e.action}</Td>
                      <Td className="text-sm">{e.actor ? `${e.actor.fullName} · ${e.actor.role}` : 'System'}</Td>
                      <Td className="hidden text-xs text-ink-3 md:table-cell">
                        {e.entityType === 'application' && e.entityId ? (
                          <Link to={`/applications/${e.entityId}`} className="hover:text-brand" onClick={(ev) => ev.stopPropagation()}>
                            application
                          </Link>
                        ) : (
                          e.entityType
                        )}
                      </Td>
                    </Tr>
                    {open === e.id && (
                      <tr>
                        <td colSpan={4} className="border-b border-line bg-canvas px-4 py-3">
                          <pre className="max-h-72 overflow-auto whitespace-pre-wrap text-xs text-ink-2">
                            {JSON.stringify({ before: e.before, after: e.after, metadata: e.metadata }, null, 2)}
                          </pre>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </Table>
            <Pagination {...q.data.page} onPage={(p) => set({ page: p })} />
          </>
        )}
      </Card>
    </>
  );
}

export function JobsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['jobs'], queryFn: () => api.get<JobStatus[]>('/admin/jobs') });
  const run = useMutation({
    mutationFn: (name: string) => api.post<{ name: string; result: Record<string, unknown> }>(`/admin/jobs/${name}/run`),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['jobs'] });
      toast.success(`${r.name} finished`);
    },
  });
  return (
    <>
      <PageHeader title="Scheduled jobs" description="Run daily at the configured time (India Standard Time). Re-running is safe." />
      <ErrorAlert error={run.error ?? q.error} className="mb-4" />
      {q.isPending ? (
        <Spinner />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          {q.data?.map((j) => (
            <Card key={j.name}>
              <CardHeader
                title={<span className="font-mono">{j.name}</span>}
                description={j.description}
                action={
                  <Button size="sm" variant="secondary" loading={run.isPending && run.variables === j.name} disabled={j.running} onClick={() => run.mutate(j.name)}>
                    <Play /> Run now
                  </Button>
                }
              />
              <CardBody className="space-y-3 text-sm">
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-ink-2">
                  <span>Last run: {formatDateTime(j.lastRunAt)}</span>
                  <span>Next: {formatDateTime(j.nextRunAt)}</span>
                  <span>Runs in 7 days: {j.runsLast7Days}</span>
                  {j.running && <Badge tone="warning">Running</Badge>}
                </div>
                {j.lastResult && (
                  <pre className="overflow-auto rounded-md bg-canvas p-3 text-xs text-ink-2">{JSON.stringify(j.lastResult, null, 2)}</pre>
                )}
              </CardBody>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

export function ChatbotFeedbackPage() {
  const [days, setDays] = useState('30');
  const q = useQuery({ queryKey: ['chatbot-feedback', days], queryFn: () => api.get<ChatbotFeedbackView>('/admin/chatbot-feedback', { days }) });
  return (
    <>
      <PageHeader
        title="Assistant feedback"
        description="How visitors rated the help assistant’s answers. Questions themselves are never stored."
        actions={
          <Select aria-label="Period" value={days} onChange={(e) => setDays(e.target.value)} className="w-40">
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </Select>
        }
      />
      {q.isPending ? (
        <Spinner />
      ) : q.error ? (
        <ErrorAlert error={q.error} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <Card>
            <CardHeader title="Ratings by answer" />
            {q.data.summary.length === 0 ? (
              <EmptyState title="No ratings in this period" />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Answer</Th>
                    <Th className="text-right">Helpful</Th>
                    <Th className="text-right">Not helpful</Th>
                    <Th className="text-right">Wrong</Th>
                  </tr>
                </thead>
                <tbody>
                  {q.data.summary.map((s) => (
                    <Tr key={s.faqId ?? 'none'}>
                      <Td>{s.title ?? <span className="text-ink-3">No specific answer</span>}</Td>
                      <Td className="text-right tabular-nums">{s.helpful}</Td>
                      <Td className="text-right tabular-nums">{s.notHelpful}</Td>
                      <Td className="text-right tabular-nums">{s.wrong}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
          <Card className="self-start">
            <CardHeader title="Recent comments" />
            {q.data.recent.length === 0 ? (
              <EmptyState title="No comments" />
            ) : (
              <ul className="divide-y divide-line">
                {q.data.recent.map((c) => (
                  <li key={c.id} className="px-5 py-3 text-sm">
                    <p>{c.feedback}</p>
                    <p className="mt-1 text-xs text-ink-3">
                      {c.category.replace('_', ' ')} · {c.faqId ?? 'general'} · {formatDateTime(c.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
