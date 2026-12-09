import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FlaskConical, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { useProfile } from '@/auth/AuthProvider';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader, DetailList } from '@/components/ui/card';
import { EmptyState, ErrorAlert, Spinner } from '@/components/ui/feedback';
import { Field, Input, Textarea } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/page';
import { Pagination, Table, Td, Th, Tr } from '@/components/ui/table';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime, instrumentLabel } from '@/lib/format';
import { useUrlState } from '@/lib/hooks';
import type { LabAssignment } from '@/lib/types';

export function LabAssignmentsPage() {
  const { values, page, set } = useUrlState(['status'] as const);
  const q = useQuery({
    queryKey: ['lab-assignments', values, page],
    queryFn: () => api.list<LabAssignment>('/lab-assignments', { status: values.status, page, pageSize: 20 }),
  });
  return (
    <>
      <PageHeader title="Lab assignments" description="Laboratory testing requested for verification cases." />
      <Card>
        <div className="flex gap-1 border-b border-line px-4 py-3">
          {[
            ['', 'All'],
            ['ASSIGNED', 'Awaiting report'],
            ['REPORTED', 'Reported'],
          ].map(([v, label]) => (
            <button key={v} onClick={() => set({ status: v })} className={cn('rounded-lg px-3 py-1.5 text-sm font-medium', values.status === v ? 'bg-brand-soft text-brand-ink' : 'text-ink-2 hover:bg-subtle')}>
              {label}
            </button>
          ))}
        </div>
        {q.isPending ? (
          <Spinner />
        ) : q.error ? (
          <div className="p-5"><ErrorAlert error={q.error} /></div>
        ) : q.data.data.length === 0 ? (
          <EmptyState icon={FlaskConical} title="No lab assignments here" />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Application</Th>
                  <Th>Instrument</Th>
                  <Th className="hidden md:table-cell">Assigned</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.data.map((l) => (
                  <Tr key={l.id}>
                    <Td>
                      <Link to={`/lab-assignments/${l.id}`} className="font-mono text-sm font-medium hover:text-brand">
                        {l.application?.applicationNumber ?? '—'}
                      </Link>
                    </Td>
                    <Td className="text-ink-2">{instrumentLabel(l.instrument)}</Td>
                    <Td className="hidden text-ink-3 md:table-cell">{formatDate(l.assignedAt)}</Td>
                    <Td><StatusBadge status={l.report?.result ?? l.status} /></Td>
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

type Row = { name: string; value: string };

export function LabAssignmentDetailPage() {
  const { id } = useParams();
  const profile = useProfile();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['lab-assignment', id], queryFn: () => api.get<LabAssignment>(`/lab-assignments/${id}`) });
  const [findings, setFindings] = useState('');
  const [result, setResult] = useState<'PASS' | 'FAIL' | ''>('');
  const [rows, setRows] = useState<Row[]>([{ name: '', value: '' }]);
  const submit = useMutation({
    mutationFn: () =>
      api.post(`/lab-assignments/${id}/report`, {
        findings: findings.trim(),
        result,
        measurements: Object.fromEntries(rows.filter((r) => r.name.trim() && r.value.trim()).map((r) => [r.name.trim(), r.value.trim()])),
      }),
    onSuccess: () => {
      qc.invalidateQueries();
      toast.success('Report submitted');
    },
  });

  if (q.isPending) return <Spinner />;
  if (q.error) return <ErrorAlert error={q.error} />;
  const l = q.data;
  const canReport = profile.role === 'lab' && l.status === 'ASSIGNED';

  return (
    <>
      <PageHeader title={<>Lab assignment <span className="font-mono">{l.application?.applicationNumber}</span></>} back={{ to: '/lab-assignments', label: 'Lab assignments' }} />
      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <Card className="self-start">
          <CardHeader title="Instrument" action={<StatusBadge status={l.status} />} />
          <CardBody>
            <DetailList
              className="sm:grid-cols-1"
              items={[
                ['Instrument', instrumentLabel(l.instrument)],
                ['Location', l.instrument?.location ?? '—'],
                ['Laboratory', l.lab?.fullName ?? '—'],
                ['Assigned', formatDate(l.assignedAt)],
              ]}
            />
          </CardBody>
        </Card>
        {l.report ? (
          <Card>
            <CardHeader title="Report" action={<StatusBadge status={l.report.result} />} description={`Submitted ${formatDateTime(l.report.submittedAt)}`} />
            <CardBody className="space-y-4">
              <p className="whitespace-pre-line text-sm">{l.report.findings}</p>
              {Object.keys(l.report.measurements).length > 0 && (
                <DetailList items={Object.entries(l.report.measurements)} />
              )}
            </CardBody>
          </Card>
        ) : canReport ? (
          <Card>
            <CardHeader title="Submit report" description="Reports are permanent once submitted." />
            <CardBody className="space-y-5">
              <ErrorAlert error={submit.error} />
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium">Result</legend>
                <div className="flex gap-2">
                  {(['PASS', 'FAIL'] as const).map((r) => (
                    <label key={r} className={cn('flex-1 cursor-pointer rounded-lg border px-3 py-2 text-center text-sm font-medium', result === r ? (r === 'PASS' ? 'border-ok bg-ok-soft text-ok' : 'border-bad bg-bad-soft text-bad') : 'border-line-strong')}>
                      <input type="radio" name="result" className="sr-only" checked={result === r} onChange={() => setResult(r)} />
                      {r === 'PASS' ? 'Pass' : 'Fail'}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Field label="Findings" hint="At least 10 characters.">
                {(ids) => <Textarea {...ids} value={findings} onChange={(e) => setFindings(e.target.value)} maxLength={4000} />}
              </Field>
              <div>
                <p className="mb-1.5 text-sm font-medium">Measurements <span className="font-normal text-ink-3">(optional)</span></p>
                <div className="space-y-2">
                  {rows.map((r, i) => (
                    <div key={i} className="flex gap-2">
                      <Input aria-label={`Measurement ${i + 1} name`} placeholder="Name, e.g. Error at 10 kg" value={r.name} maxLength={40} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                      <Input aria-label={`Measurement ${i + 1} value`} placeholder="Value" value={r.value} maxLength={200} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                      <Button variant="ghost" size="icon" aria-label="Remove measurement" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                        <Trash2 />
                      </Button>
                    </div>
                  ))}
                  {rows.length < 30 && (
                    <Button variant="ghost" size="sm" onClick={() => setRows([...rows, { name: '', value: '' }])}>
                      <Plus /> Add measurement
                    </Button>
                  )}
                </div>
              </div>
              <Button className="w-full" disabled={!result || findings.trim().length < 10} loading={submit.isPending} onClick={() => submit.mutate()}>
                Submit report
              </Button>
            </CardBody>
          </Card>
        ) : (
          <Card>
            <EmptyState title="Report not submitted yet" />
          </Card>
        )}
      </div>
    </>
  );
}
