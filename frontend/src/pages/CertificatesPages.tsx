import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ExternalLink, FileBadge2, ShieldX } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { useProfile } from '@/auth/AuthProvider';
import { QrCode } from '@/components/QrCode';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader, DetailList } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Alert, EmptyState, ErrorAlert, Spinner } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/page';
import { Pagination, Table, Td, Th, Tr } from '@/components/ui/table';
import { api } from '@/lib/api';
import { CERTIFICATE_STATUS_LABEL, formatDate, formatDateTime, instrumentTypeLabel } from '@/lib/format';
import { useUrlState } from '@/lib/hooks';
import type { Certificate } from '@/lib/types';

export function CertificatesPage() {
  const { values, page, set } = useUrlState(['status', 'q', 'expiring'] as const);
  const [search, setSearch] = useState(values.q);
  const q = useQuery({
    queryKey: ['certificates', values, page],
    queryFn: () =>
      api.list<Certificate>('/certificates', {
        status: values.status || (values.expiring ? 'VALID,EXPIRING_SOON' : undefined),
        q: values.q,
        expiringWithinDays: values.expiring || undefined,
        page,
        pageSize: 20,
      }),
  });

  return (
    <>
      <PageHeader title="Certificates" description="Signed verification certificates. Status is worked out live from today’s date." />
      <Card>
        <form
          role="search"
          className="flex flex-wrap gap-3 border-b border-line p-4"
          onSubmit={(e) => {
            e.preventDefault();
            set({ q: search.trim().toUpperCase() });
          }}
        >
          <Input aria-label="Certificate number" placeholder="MV-2026-000123" value={search} onChange={(e) => setSearch(e.target.value)} className="w-56 font-mono" />
          <Select aria-label="Status" value={values.status} onChange={(e) => set({ status: e.target.value })} className="w-48">
            <option value="">All statuses</option>
            {Object.entries(CERTIFICATE_STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Select aria-label="Expiry" value={values.expiring} onChange={(e) => set({ expiring: e.target.value })} className="w-48">
            <option value="">Any expiry date</option>
            <option value="30">Expiring within 30 days</option>
            <option value="90">Expiring within 90 days</option>
          </Select>
        </form>
        {q.isPending ? (
          <Spinner />
        ) : q.error ? (
          <div className="p-5"><ErrorAlert error={q.error} /></div>
        ) : q.data.data.length === 0 ? (
          <EmptyState icon={FileBadge2} title="No certificates here" />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Certificate</Th>
                  <Th>Instrument</Th>
                  <Th className="hidden md:table-cell">Valid until</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.data.map((c) => (
                  <Tr key={c.id}>
                    <Td>
                      <Link to={`/certificates/${c.id}`} className="font-mono text-sm font-medium hover:text-brand">
                        {c.certificateNumber}
                      </Link>
                      <div className="text-xs text-ink-3">Issued {formatDate(c.issueDate)}</div>
                    </Td>
                    <Td className="text-ink-2">
                      {c.instrument.manufacturer} {c.instrument.model}
                      <div className="font-mono text-xs text-ink-3">{c.instrument.serialNumber}</div>
                    </Td>
                    <Td className="hidden md:table-cell">
                      {formatDate(c.expiryDate)}
                      {(c.status === 'VALID' || c.status === 'EXPIRING_SOON') && <div className="text-xs text-ink-3">{c.daysToExpiry} days left</div>}
                    </Td>
                    <Td><StatusBadge status={c.status} /></Td>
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

const revokeSchema = z.object({ reason: z.string().trim().min(10, 'Give the reason (at least 10 characters)').max(2000) });

function RevokeDialog({ cert, open, onOpenChange }: { cert: Certificate; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const form = useForm({ resolver: zodResolver(revokeSchema), defaultValues: { reason: '' } });
  const revoke = useMutation({
    mutationFn: (v: { reason: string }) => api.post(`/certificates/${cert.id}/revoke`, v),
    onSuccess: () => {
      qc.invalidateQueries();
      toast.success(`Certificate ${cert.certificateNumber} revoked`);
      onOpenChange(false);
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Revoke ${cert.certificateNumber}?`}
      description="Anyone who scans it will see that it is revoked. The instrument is also marked revoked. This cannot be undone."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="danger" form="revoke-form" type="submit" loading={revoke.isPending}>
            Revoke certificate
          </Button>
        </>
      }
    >
      <form id="revoke-form" onSubmit={form.handleSubmit((v) => revoke.mutate(v))} noValidate className="space-y-4">
        <ErrorAlert error={revoke.error} />
        <Field label="Reason" hint="Recorded in the audit log." error={form.formState.errors.reason?.message}>
          {(ids) => <Textarea {...ids} {...form.register('reason')} />}
        </Field>
      </form>
    </Dialog>
  );
}

export function CertificateDetailPage() {
  const { id } = useParams();
  const profile = useProfile();
  const [revokeOpen, setRevokeOpen] = useState(false);
  const q = useQuery({ queryKey: ['certificate', id], queryFn: () => api.get<Certificate>(`/certificates/${id}`) });
  const pdf = useMutation({
    mutationFn: () => api.get<{ url: string; fileName: string }>(`/certificates/${id}/pdf`),
    onSuccess: ({ url }) => window.open(url, '_blank', 'noopener'),
  });

  if (q.isPending) return <Spinner />;
  if (q.error) return <ErrorAlert error={q.error} />;
  const c = q.data;
  const inForce = c.status === 'VALID' || c.status === 'EXPIRING_SOON';

  return (
    <>
      <PageHeader
        title={<span className="font-mono">{c.certificateNumber}</span>}
        description={`${instrumentTypeLabel(c.instrument.instrumentType)} · ${c.instrument.manufacturer} ${c.instrument.model}`}
        back={{ to: '/certificates', label: 'Certificates' }}
        actions={
          <>
            {c.allowedActions.includes('revoke') && (
              <Button variant="secondary" onClick={() => setRevokeOpen(true)}>
                <ShieldX /> Revoke
              </Button>
            )}
            {c.allowedActions.includes('downloadPdf') && (
              <Button loading={pdf.isPending} onClick={() => pdf.mutate()}>
                <Download /> Download PDF
              </Button>
            )}
          </>
        }
      />
      <ErrorAlert error={pdf.error} className="mb-6" />
      {c.status === 'EXPIRING_SOON' && profile.role === 'merchant' && (
        <Alert tone="warning" title={`Expires in ${c.daysToExpiry} days`} className="mb-6">
          Apply for reverification from the{' '}
          <Link to={`/instruments/${c.instrumentId}`} className="font-medium underline">
            instrument page
          </Link>{' '}
          before {formatDate(c.expiryDate)}.
        </Alert>
      )}
      {c.status === 'REVOKED' && (
        <Alert tone="danger" title={`Revoked ${formatDate(c.revokedAt)}`} className="mb-6">
          {c.revokedReason}
        </Alert>
      )}
      {c.status === 'SUPERSEDED' && c.supersededBy && (
        <Alert tone="info" title="Replaced by a newer certificate" className="mb-6">
          <Link to={`/certificates/${c.supersededBy.id}`} className="font-mono font-medium underline">
            {c.supersededBy.certificateNumber}
          </Link>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader title="Certificate" action={<StatusBadge status={c.status} />} />
          <CardBody>
            <DetailList
              items={[
                ['Issued', formatDate(c.issueDate)],
                ['Valid until', `${formatDate(c.expiryDate)}${inForce ? ` (${c.daysToExpiry} days)` : ''}`],
                ['Serial number', <span className="font-mono">{c.instrument.serialNumber}</span>],
                ['Capacity / class', `${c.instrument.capacity} · ${c.instrument.accuracyClass}`],
                ['Location', c.instrument.location],
                ['Inspected on', formatDate(c.instrument.inspectionDate)],
                ['Owner', c.owner ? `${c.owner.fullName}${c.owner.organization ? `, ${c.owner.organization}` : ''}` : '—'],
                ['Issued by', c.issuedBy?.fullName ?? '—'],
                ['Jurisdiction', c.jurisdiction?.name ?? '—'],
                ['Signing key', <span className="font-mono">{c.keyId}</span>],
                ['Recorded', formatDateTime(c.createdAt)],
                ['Application', <Link className="text-brand hover:underline" to={`/applications/${c.applicationId}`}>Open case</Link>],
              ]}
            />
          </CardBody>
        </Card>
        <Card className="self-start">
          <CardHeader title="Verification QR code" description="Printed on the certificate. Scanning it checks the signature and live status." />
          <CardBody className="flex flex-col items-center gap-4">
            <div className="rounded-lg border border-line p-3">
              <QrCode value={c.verifyUrl} size={180} label={`QR code to verify ${c.certificateNumber}`} />
            </div>
            <Button asChild variant="secondary" size="sm">
              <a href={c.verifyUrl} target="_blank" rel="noreferrer">
                <ExternalLink /> Open verification page
              </a>
            </Button>
          </CardBody>
        </Card>
      </div>
      {c.allowedActions.includes('revoke') && <RevokeDialog cert={c} open={revokeOpen} onOpenChange={setRevokeOpen} />}
    </>
  );
}
