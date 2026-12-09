import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader, DetailList } from '@/components/ui/card';
import { Alert, ErrorAlert, Spinner } from '@/components/ui/feedback';
import { Field, Textarea } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/page';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate, instrumentLabel } from '@/lib/format';
import type { DecisionReview, InspectionForm } from '@/lib/types';

/** Everything an approver needs to decide one case, on one screen. */
export function ReviewPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [choice, setChoice] = useState<'APPROVED' | 'REJECTED' | null>(null);
  const [reason, setReason] = useState('');
  const review = useQuery({ queryKey: ['review', id], queryFn: () => api.get<DecisionReview>(`/applications/${id}/review`) });
  const formDef = useQuery({ queryKey: ['inspection-form'], queryFn: () => api.get<InspectionForm>('/reference/inspection-form'), staleTime: Infinity });
  const decide = useMutation({
    mutationFn: () => api.post(`/applications/${id}/decision`, { decision: choice, reason: reason.trim() }),
    onSuccess: () => {
      qc.invalidateQueries();
      toast.success(choice === 'APPROVED' ? 'Application approved' : 'Application rejected');
      navigate(`/applications/${id}`);
    },
  });

  if (review.isPending || formDef.isPending) return <Spinner />;
  if (review.error || formDef.error) return <ErrorAlert error={review.error ?? formDef.error} />;
  const r = review.data;
  const a = r.application;
  const ins = r.inspection.inspection;
  const reasonTooShort = choice === 'REJECTED' && reason.trim().length < 10;

  return (
    <>
      <PageHeader
        title={<>Review <span className="font-mono">{a.applicationNumber}</span></>}
        description={instrumentLabel(a.instrument)}
        back={{ to: `/applications/${id}`, label: 'Back to case' }}
      />
      {!r.canDecide && (
        <Alert tone="info" title="You cannot decide this case" className="mb-6">
          Either it is not awaiting a decision, or you inspected it yourself (the inspecting officer never decides their own case).
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Inspection" action={ins?.result && <StatusBadge status={ins.result} />} />
            <CardBody className="space-y-5">
              {!ins ? (
                <p className="text-sm text-ink-3">No submitted inspection.</p>
              ) : (
                <>
                  <DetailList items={[['Date', formatDate(ins.inspectionDate)], ['Officer', a.assignedOfficer?.fullName ?? '—']]} />
                  <ul className="divide-y divide-line rounded-lg border border-line">
                    {formDef.data.checklist.map((c) => {
                      const v = ins.checklist[c.key];
                      return (
                        <li key={c.key} className="flex justify-between gap-3 px-3 py-2 text-sm">
                          <span>{c.label}</span>
                          <span className={cn('font-medium', v === 'fail' ? 'text-bad' : v === 'pass' ? 'text-ok' : 'text-ink-3')}>{v ? v.toUpperCase() : '—'}</span>
                        </li>
                      );
                    })}
                  </ul>
                  <DetailList items={formDef.data.observations.map((o) => [o.label, ins.observations[o.key] || '—'] as [string, string])} />
                  {ins.remarks && <p className="rounded-md bg-canvas px-3 py-2 text-sm text-ink-2">{ins.remarks}</p>}
                  {r.inspection.photos.length > 0 && (
                    <ul className="grid grid-cols-3 gap-2">
                      {r.inspection.photos.map((p) =>
                        p.url ? (
                          <li key={p.id}>
                            <a href={p.url} target="_blank" rel="noreferrer">
                              <img src={p.url} alt={p.caption || 'Inspection photograph'} className="aspect-[4/3] w-full rounded-md object-cover" />
                            </a>
                          </li>
                        ) : null
                      )}
                    </ul>
                  )}
                </>
              )}
            </CardBody>
          </Card>
          {r.labs.length > 0 && (
            <Card>
              <CardHeader title="Laboratory reports" />
              <ul className="divide-y divide-line">
                {r.labs.map((l) => (
                  <li key={l.id} className="space-y-1 px-5 py-4">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">{l.lab?.fullName ?? 'Laboratory'}</span>
                      <StatusBadge status={l.report?.result ?? l.status} />
                    </div>
                    {l.report ? <p className="text-sm text-ink-2">{l.report.findings}</p> : <p className="text-sm text-ink-3">Report not submitted yet.</p>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <Card className="self-start">
          <CardHeader title="Decision" />
          <CardBody className="space-y-4">
            {r.approveBlockers.length > 0 && (
              <Alert tone="warning" title="Cannot approve yet">
                <ul className="list-disc pl-4">
                  {r.approveBlockers.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </Alert>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                disabled={!r.canDecide || r.approveBlockers.length > 0}
                onClick={() => setChoice('APPROVED')}
                className={cn('flex items-center justify-center gap-2 rounded-lg border px-3 py-3 text-sm font-medium disabled:opacity-40', choice === 'APPROVED' ? 'border-ok bg-ok-soft text-ok' : 'border-line-strong hover:bg-canvas')}
              >
                <CheckCircle2 className="size-4" /> Approve
              </button>
              <button
                disabled={!r.canDecide || !r.canReject}
                onClick={() => setChoice('REJECTED')}
                className={cn('flex items-center justify-center gap-2 rounded-lg border px-3 py-3 text-sm font-medium disabled:opacity-40', choice === 'REJECTED' ? 'border-bad bg-bad-soft text-bad' : 'border-line-strong hover:bg-canvas')}
              >
                <XCircle className="size-4" /> Reject
              </button>
            </div>
            {choice && (
              <Field
                label={choice === 'REJECTED' ? 'Reason for rejection' : 'Note'}
                optional={choice === 'APPROVED'}
                hint={choice === 'REJECTED' ? 'At least 10 characters. The merchant will see this.' : undefined}
              >
                {(ids) => <Textarea {...ids} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} />}
              </Field>
            )}
            <ErrorAlert error={decide.error} />
            <Button className="w-full" disabled={!choice || reasonTooShort} loading={decide.isPending} onClick={() => decide.mutate()}>
              Record decision
            </Button>
            <p className="text-xs text-ink-3">
              After approval, issue the certificate from the <Link to={`/applications/${id}`} className="underline">case page</Link>.
            </p>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
