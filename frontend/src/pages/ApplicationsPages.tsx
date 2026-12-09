import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, ClipboardPen, FlaskConical, Gavel, RotateCcw, Stamp, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { isApprover, useProfile } from '@/auth/AuthProvider';
import { Timeline } from '@/components/Timeline';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader, DetailList } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Alert, EmptyState, ErrorAlert, Spinner } from '@/components/ui/feedback';
import { Field, Input, Textarea } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/page';
import { Pagination, Table, Td, Th, Tr } from '@/components/ui/table';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { APPLICATION_STATUS_LABEL, formatDate, formatDateTime, instrumentLabel, VERIFICATION_TYPE_LABEL } from '@/lib/format';
import { useUrlState } from '@/lib/hooks';
import type { Application, ApplicationDetail, ApplicationStatus, Assignee, AuditEntry, Certificate, Profile } from '@/lib/types';

type Tab = { label: string; params: Record<string, string> };

function tabsFor(p: Profile): Tab[] {
  const all: Tab = { label: 'All', params: {} };
  if (p.role === 'merchant')
    return [all, { label: 'Open', params: { status: 'SUBMITTED,ASSIGNED,INSPECTED,APPROVED' } }, { label: 'Rejected', params: { status: 'REJECTED' } }, { label: 'Certified', params: { status: 'CERTIFICATE_ISSUED' } }];
  if (p.role === 'officer') {
    const t: Tab[] = [{ label: 'To inspect', params: { assignedToMe: 'true', status: 'ASSIGNED' } }, { label: 'Assigned to me', params: { assignedToMe: 'true' } }];
    if (isApprover(p)) t.push({ label: 'Awaiting decision', params: { status: 'INSPECTED' } }, { label: 'To certify', params: { status: 'APPROVED' } });
    return [...t, all];
  }
  return [
    all,
    { label: 'Unassigned', params: { status: 'SUBMITTED' } },
    { label: 'With officer', params: { status: 'ASSIGNED' } },
    { label: 'Awaiting decision', params: { status: 'INSPECTED' } },
    { label: 'To certify', params: { status: 'APPROVED' } },
    { label: 'Rejected', params: { status: 'REJECTED' } },
  ];
}

export function ApplicationsPage() {
  const profile = useProfile();
  const { values, page, set } = useUrlState(['status', 'assignedToMe', 'q'] as const);
  const [search, setSearch] = useState(values.q);
  const tabs = tabsFor(profile);
  const active = tabs.findIndex((t) => (t.params.status ?? '') === values.status && (t.params.assignedToMe ?? '') === values.assignedToMe);
  const q = useQuery({
    queryKey: ['applications', values, page],
    queryFn: () => api.list<Application>('/applications', { ...values, page, pageSize: 20 }),
  });

  return (
    <>
      <PageHeader title="Applications" description="Verification requests and where each one stands." />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div role="tablist" aria-label="Filter applications" className="flex flex-wrap gap-1">
            {tabs.map((t, i) => (
              <button
                key={t.label}
                role="tab"
                aria-selected={i === active}
                onClick={() => set({ status: t.params.status ?? null, assignedToMe: t.params.assignedToMe ?? null })}
                className={cn('rounded-lg px-3 py-1.5 text-sm font-medium', i === active ? 'bg-brand-soft text-brand-ink' : 'text-ink-2 hover:bg-subtle')}
              >
                {t.label}
              </button>
            ))}
          </div>
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              set({ q: search.trim().toUpperCase() });
            }}
          >
            <Input aria-label="Application number" placeholder="APP-2026-000123" value={search} onChange={(e) => setSearch(e.target.value)} className="w-52 font-mono" />
          </form>
        </div>
        {q.isPending ? (
          <Spinner />
        ) : q.error ? (
          <div className="p-5"><ErrorAlert error={q.error} /></div>
        ) : q.data.data.length === 0 ? (
          <EmptyState icon={ClipboardCheck} title="No applications here" />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Application</Th>
                  <Th>Instrument</Th>
                  <Th className="hidden md:table-cell">{profile.role === 'merchant' ? 'Officer' : 'Applicant'}</Th>
                  <Th className="hidden lg:table-cell">Updated</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.data.map((a) => (
                  <Tr key={a.id}>
                    <Td>
                      <Link to={`/applications/${a.id}`} className="font-mono text-sm font-medium hover:text-brand">
                        {a.applicationNumber}
                      </Link>
                      <div className="text-xs text-ink-3">
                        {VERIFICATION_TYPE_LABEL[a.verificationType]}
                        {a.attemptNo > 1 && ` · attempt ${a.attemptNo}`}
                      </div>
                    </Td>
                    <Td className="max-w-64 truncate text-ink-2">{instrumentLabel(a.instrument)}</Td>
                    <Td className="hidden text-ink-2 md:table-cell">
                      {profile.role === 'merchant' ? (a.assignedOfficer?.fullName ?? '—') : a.applicant?.organization || a.applicant?.fullName || '—'}
                    </Td>
                    <Td className="hidden text-ink-3 lg:table-cell">{formatDate(a.updatedAt)}</Td>
                    <Td><StatusBadge status={a.status} /></Td>
                  </Tr>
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

function AssignDialog({ app, role, open, onOpenChange }: { app: ApplicationDetail; role: 'officer' | 'lab'; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const [selected, setSelected] = useState('');
  const people = useQuery({
    queryKey: ['assignees', app.id, role],
    queryFn: () => api.get<Assignee[]>(`/applications/${app.id}/assignees`, { role }),
    enabled: open,
  });
  const assign = useMutation({
    mutationFn: () =>
      role === 'officer'
        ? api.post(`/applications/${app.id}/assign`, { officerId: selected })
        : api.post(`/applications/${app.id}/lab-assignments`, { labUserId: selected }),
    onSuccess: () => {
      qc.invalidateQueries();
      toast.success(role === 'officer' ? 'Officer assigned' : 'Laboratory assigned');
      onOpenChange(false);
    },
  });
  const title = role === 'officer' ? (app.assignedOfficerId ? 'Reassign officer' : 'Assign officer') : 'Assign laboratory';
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={role === 'officer' ? `Active officers in ${app.jurisdiction?.name ?? 'this jurisdiction'}, least busy first.` : 'When a laboratory is assigned, approval also needs its passing report.'}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!selected} loading={assign.isPending} onClick={() => assign.mutate()}>
            Assign
          </Button>
        </>
      }
    >
      <ErrorAlert error={assign.error ?? people.error} className="mb-3" />
      {people.isPending ? (
        <Spinner />
      ) : people.data?.length === 0 ? (
        <Alert tone="warning" title={role === 'officer' ? 'No active officers in this jurisdiction' : 'No active laboratories'}>
          Add one under Users first.
        </Alert>
      ) : (
        <fieldset className="space-y-2">
          <legend className="sr-only">{title}</legend>
          {people.data?.map((p) => (
            <label key={p.id} className={cn('flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5', selected === p.id ? 'border-brand bg-brand-soft/50' : 'border-line hover:bg-subtle')}>
              <input type="radio" name="assignee" value={p.id} checked={selected === p.id} onChange={() => setSelected(p.id)} className="accent-brand" />
              <span className="flex-1">
                <span className="block text-sm font-medium">{p.fullName}</span>
                {p.organization && <span className="block text-xs text-ink-3">{p.organization}</span>}
              </span>
              <span className="text-xs text-ink-3">{p.openCases} open</span>
            </label>
          ))}
        </fieldset>
      )}
    </Dialog>
  );
}

const resubmitSchema = z.object({ notes: z.string().trim().min(5, 'Describe what was corrected (at least 5 characters)').max(2000) });

function ResubmitDialog({ app, open, onOpenChange }: { app: ApplicationDetail; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const form = useForm({ resolver: zodResolver(resubmitSchema), defaultValues: { notes: '' } });
  const resubmit = useMutation({
    mutationFn: (v: { notes: string }) => api.post(`/applications/${app.id}/resubmit`, v),
    onSuccess: () => {
      qc.invalidateQueries();
      toast.success('Application resubmitted');
      onOpenChange(false);
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Resubmit application"
      description="It goes back to the directorate as a new attempt. The earlier attempt stays on record."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button form="resubmit-form" type="submit" loading={resubmit.isPending}>
            Resubmit
          </Button>
        </>
      }
    >
      <form id="resubmit-form" onSubmit={form.handleSubmit((v) => resubmit.mutate(v))} noValidate className="space-y-4">
        <ErrorAlert error={resubmit.error} />
        {app.decisionReason && (
          <Alert tone="warning" title="Reason for rejection">
            {app.decisionReason}
          </Alert>
        )}
        <Field label="What did you correct?" error={form.formState.errors.notes?.message}>
          {(ids) => <Textarea {...ids} {...form.register('notes')} />}
        </Field>
      </form>
    </Dialog>
  );
}

function CaseAudit({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['case-audit', id], queryFn: () => api.get<AuditEntry[]>(`/applications/${id}/audit`) });
  return (
    <Card>
      <CardHeader title="Audit trail" description="Every recorded action on this case." />
      {q.isPending ? (
        <Spinner />
      ) : q.error ? (
        <div className="p-5"><ErrorAlert error={q.error} /></div>
      ) : (
        <Table>
          <tbody>
            {q.data.map((e) => (
              <Tr key={e.id}>
                <Td className="whitespace-nowrap text-xs text-ink-3">{formatDateTime(e.createdAt)}</Td>
                <Td className="font-mono text-xs">{e.action}</Td>
                <Td className="text-sm text-ink-2">{e.actor ? `${e.actor.fullName} (${e.actor.role})` : 'System'}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

export function ApplicationDetailPage() {
  const { id } = useParams();
  const profile = useProfile();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<null | 'officer' | 'lab' | 'resubmit'>(null);
  const q = useQuery({ queryKey: ['application', id], queryFn: () => api.get<ApplicationDetail>(`/applications/${id}`) });
  const issue = useMutation({
    mutationFn: () => api.post<Certificate>(`/applications/${id}/certificate`),
    onSuccess: (cert) => {
      qc.invalidateQueries();
      toast.success(`Certificate ${cert.certificateNumber} issued`);
      navigate(`/certificates/${cert.id}`);
    },
  });

  if (q.isPending) return <Spinner />;
  if (q.error) return <ErrorAlert error={q.error} />;
  const a = q.data;
  const can = (x: ApplicationDetail['allowedActions'][number]) => a.allowedActions.includes(x);
  const submitted = a.inspections.filter((i) => i.status === 'SUBMITTED');

  return (
    <>
      <PageHeader
        title={<span className="font-mono">{a.applicationNumber}</span>}
        description={`${VERIFICATION_TYPE_LABEL[a.verificationType]} · submitted ${formatDate(a.submittedAt)}${a.attemptNo > 1 ? ` · attempt ${a.attemptNo}` : ''}`}
        back={{ to: '/applications', label: 'Applications' }}
        actions={
          <>
            {can('resubmit') && (
              <Button onClick={() => setDialog('resubmit')}>
                <RotateCcw /> Resubmit
              </Button>
            )}
            {(can('assignOfficer') || can('reassignOfficer')) && (
              <Button variant={can('assignOfficer') ? 'primary' : 'secondary'} onClick={() => setDialog('officer')}>
                <UserPlus /> {can('assignOfficer') ? 'Assign officer' : 'Reassign officer'}
              </Button>
            )}
            {can('assignLab') && (
              <Button variant="secondary" onClick={() => setDialog('lab')}>
                <FlaskConical /> Assign laboratory
              </Button>
            )}
            {can('recordInspection') && (
              <Button asChild>
                <Link to={`/applications/${a.id}/inspection`}>
                  <ClipboardPen /> Record inspection
                </Link>
              </Button>
            )}
            {can('decide') && (
              <Button asChild>
                <Link to={`/applications/${a.id}/review`}>
                  <Gavel /> Review and decide
                </Link>
              </Button>
            )}
            {can('issueCertificate') && (
              <Button loading={issue.isPending} onClick={() => issue.mutate()}>
                <Stamp /> Issue certificate
              </Button>
            )}
          </>
        }
      />
      <ErrorAlert error={issue.error} className="mb-6" />

      {a.status === 'REJECTED' && a.decisionReason && (
        <Alert tone="danger" title="This application was rejected" className="mb-6">
          {a.decisionReason}
          {can('resubmit') && <p className="mt-1">Fix the problem, then choose Resubmit.</p>}
        </Alert>
      )}
      {a.status === 'CERTIFICATE_ISSUED' && (
        <Alert tone="success" title="Certificate issued" className="mb-6">
          <Link to="/certificates" className="font-medium underline">
            Open certificates
          </Link>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Case" action={<StatusBadge status={a.status} />} />
            <CardBody>
              <DetailList
                items={[
                  ['Instrument', a.instrument ? <Link className="text-brand hover:underline" to={`/instruments/${a.instrument.id}`}>{instrumentLabel(a.instrument)}</Link> : '—'],
                  ['Location', a.instrument?.location ?? '—'],
                  ['Applicant', a.applicant ? `${a.applicant.fullName}${a.applicant.organization ? `, ${a.applicant.organization}` : ''}` : '—'],
                  ['Jurisdiction', a.jurisdiction?.name ?? '—'],
                  ['Officer', a.assignedOfficer?.fullName ?? 'Not assigned yet'],
                  ['Decided by', a.decidedBy ? `${a.decidedBy.fullName} · ${formatDate(a.decidedAt)}` : '—'],
                  ['Applicant notes', a.applicantNotes || '—'],
                ]}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Inspection" />
            {submitted.length === 0 ? (
              <EmptyState title={a.status === 'ASSIGNED' ? 'Inspection not recorded yet' : 'No inspection yet'} />
            ) : (
              <ul className="divide-y divide-line">
                {submitted.map((i) => (
                  <li key={i.id} className="px-5 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium">
                        Attempt {i.attemptNo} · {formatDate(i.inspectionDate)} · {i.officerName ?? 'Officer'}
                      </p>
                      {i.result && <StatusBadge status={i.result} />}
                    </div>
                    {i.remarks && <p className="mt-2 text-sm text-ink-2">{i.remarks}</p>}
                  </li>
                ))}
              </ul>
            )}
            {(profile.role !== 'merchant') && a.status !== 'SUBMITTED' && (
              <div className="border-t border-line px-5 py-3">
                <Link className="text-sm font-medium text-brand hover:underline" to={`/applications/${a.id}/inspection`}>
                  View inspection record and photographs
                </Link>
              </div>
            )}
          </Card>
          {profile.role === 'admin' && <CaseAudit id={a.id} />}
        </div>

        <Card className="self-start">
          <CardHeader title="Progress" />
          <CardBody>
            <Timeline entries={a.history} />
          </CardBody>
        </Card>
      </div>

      {(can('assignOfficer') || can('reassignOfficer')) && <AssignDialog app={a} role="officer" open={dialog === 'officer'} onOpenChange={(o) => setDialog(o ? 'officer' : null)} />}
      {can('assignLab') && <AssignDialog app={a} role="lab" open={dialog === 'lab'} onOpenChange={(o) => setDialog(o ? 'lab' : null)} />}
      {can('resubmit') && <ResubmitDialog app={a} open={dialog === 'resubmit'} onOpenChange={(o) => setDialog(o ? 'resubmit' : null)} />}
    </>
  );
}

export const STATUS_OPTIONS = Object.entries(APPLICATION_STATUS_LABEL) as Array<[ApplicationStatus, string]>;
