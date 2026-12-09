import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Scale, Search, Send } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { useProfile } from '@/auth/AuthProvider';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader, DetailList } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState, ErrorAlert, Spinner } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/page';
import { Pagination, Table, Td, Th, Tr } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';
import { formatDate, INSTRUMENT_STATUS_LABEL, INSTRUMENT_TYPE_LABEL, instrumentTypeLabel, VERIFICATION_TYPE_LABEL } from '@/lib/format';
import { useUrlState } from '@/lib/hooks';
import { INSTRUMENT_TYPES, VERIFICATION_TYPES, type Instrument, type InstrumentDetail, type Jurisdiction, type VerificationType } from '@/lib/types';

export function InstrumentsPage() {
  const profile = useProfile();
  const { values, page, set } = useUrlState(['q', 'status'] as const);
  const [search, setSearch] = useState(values.q);
  const q = useQuery({
    queryKey: ['instruments', values, page],
    queryFn: () => api.list<Instrument>('/instruments', { q: values.q, status: values.status, page, pageSize: 20 }),
  });

  return (
    <>
      <PageHeader
        title="Instruments"
        description={profile.role === 'merchant' ? 'Weighing and measuring instruments you use in trade.' : 'Registered instruments you can see.'}
        actions={
          profile.role === 'merchant' && (
            <Button asChild>
              <Link to="/instruments/new">
                <Plus /> Register instrument
              </Link>
            </Button>
          )
        }
      />
      <Card>
        <form
          className="flex flex-wrap gap-3 border-b border-line p-4"
          onSubmit={(e) => {
            e.preventDefault();
            set({ q: search.trim() });
          }}
          role="search"
        >
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
            <Input aria-label="Search instruments" placeholder="Serial, manufacturer, model or location" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
          </div>
          <Select aria-label="Status" value={values.status} onChange={(e) => set({ status: e.target.value })} className="w-48">
            <option value="">All statuses</option>
            {Object.entries(INSTRUMENT_STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </form>
        {q.isPending ? (
          <Spinner />
        ) : q.error ? (
          <div className="p-5"><ErrorAlert error={q.error} /></div>
        ) : q.data.data.length === 0 ? (
          <EmptyState icon={Scale} title={values.q || values.status ? 'No instruments match' : 'No instruments yet'}>
            {profile.role === 'merchant' && !values.q && 'Register your first instrument to apply for verification.'}
          </EmptyState>
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Instrument</Th>
                  <Th>Serial number</Th>
                  <Th className="hidden md:table-cell">Location</Th>
                  {profile.role !== 'merchant' && <Th className="hidden lg:table-cell">Owner</Th>}
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.data.map((i) => (
                  <Tr key={i.id}>
                    <Td>
                      <Link to={`/instruments/${i.id}`} className="font-medium text-ink hover:text-brand">
                        {i.manufacturer} {i.model}
                      </Link>
                      <div className="text-xs text-ink-3">{instrumentTypeLabel(i.instrumentType)} · {i.capacity}</div>
                    </Td>
                    <Td className="font-mono text-xs">{i.serialNumber}</Td>
                    <Td className="hidden max-w-56 truncate text-ink-2 md:table-cell">{i.location}</Td>
                    {profile.role !== 'merchant' && <Td className="hidden text-ink-2 lg:table-cell">{i.owner?.organization || i.owner?.fullName || '—'}</Td>}
                    <Td><StatusBadge status={i.status} /></Td>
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

const instrumentSchema = z.object({
  instrumentType: z.enum(INSTRUMENT_TYPES, 'Select the instrument type'),
  manufacturer: z.string().trim().min(1, 'Manufacturer is required').max(120),
  model: z.string().trim().min(1, 'Model is required').max(120),
  serialNumber: z
    .string()
    .trim()
    .min(1, 'Serial number is required')
    .max(80)
    .regex(/^[A-Za-z0-9][A-Za-z0-9 ./_-]*$/, 'Use letters, digits, spaces and . / _ - only'),
  capacity: z.string().trim().min(1, 'Capacity is required').max(60),
  accuracyClass: z.string().trim().min(1, 'Accuracy class is required').max(40),
  location: z.string().trim().min(1, 'Location is required').max(240),
  jurisdictionId: z.string().uuid('Select a jurisdiction'),
});
type InstrumentInput = z.infer<typeof instrumentSchema>;

export function useJurisdictions() {
  return useQuery({ queryKey: ['jurisdictions'], queryFn: () => api.get<Jurisdiction[]>('/jurisdictions'), staleTime: 10 * 60_000 });
}

/** Register (no id) or edit (with id) an instrument. */
export function InstrumentFormPage() {
  const { id } = useParams();
  const editing = !!id;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const jurisdictions = useJurisdictions();
  const existing = useQuery({ queryKey: ['instrument', id], queryFn: () => api.get<InstrumentDetail>(`/instruments/${id}`), enabled: editing });

  const form = useForm<InstrumentInput>({
    resolver: zodResolver(instrumentSchema),
    values: existing.data
      ? {
          instrumentType: existing.data.instrumentType,
          manufacturer: existing.data.manufacturer,
          model: existing.data.model,
          serialNumber: existing.data.serialNumber,
          capacity: existing.data.capacity,
          accuracyClass: existing.data.accuracyClass,
          location: existing.data.location,
          jurisdictionId: existing.data.jurisdictionId,
        }
      : undefined,
    defaultValues: { instrumentType: 'weighing_scale', manufacturer: '', model: '', serialNumber: '', capacity: '', accuracyClass: 'Class III', location: '', jurisdictionId: '' },
  });

  const save = useMutation({
    mutationFn: (v: InstrumentInput) => (editing ? api.patch<Instrument>(`/instruments/${id}`, v) : api.post<Instrument>('/instruments', v)),
    onSuccess: (inst) => {
      qc.invalidateQueries({ queryKey: ['instruments'] });
      qc.invalidateQueries({ queryKey: ['instrument', inst.id] });
      toast.success(editing ? 'Instrument updated' : 'Instrument registered');
      navigate(`/instruments/${inst.id}`);
    },
    onError: (err) => {
      if (err instanceof ApiError) for (const d of err.details) form.setError(d.path as keyof InstrumentInput, { message: d.message });
    },
  });

  if (editing && existing.isPending) return <Spinner />;
  if (editing && existing.error) return <ErrorAlert error={existing.error} />;
  const e = form.formState.errors;

  return (
    <>
      <PageHeader
        title={editing ? 'Edit instrument' : 'Register an instrument'}
        description="Enter the details exactly as they appear on the instrument’s data plate."
        back={editing ? { to: `/instruments/${id}`, label: 'Back to instrument' } : { to: '/instruments', label: 'Instruments' }}
      />
      <Card className="max-w-3xl">
        <form onSubmit={form.handleSubmit((v) => save.mutate(v))} noValidate>
          <CardBody className="grid gap-5 sm:grid-cols-2">
            {save.error && <ErrorAlert error={save.error} className="sm:col-span-2" />}
            <Field label="Instrument type" error={e.instrumentType?.message}>
              {(ids) => (
                <Select {...ids} {...form.register('instrumentType')}>
                  {INSTRUMENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {INSTRUMENT_TYPE_LABEL[t]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Jurisdiction" hint="The Legal Metrology office for the instrument’s location." error={e.jurisdictionId?.message}>
              {(ids) => (
                <Select {...ids} {...form.register('jurisdictionId')} disabled={jurisdictions.isPending}>
                  <option value="">Select…</option>
                  {jurisdictions.data?.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.name} ({j.code})
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Manufacturer" error={e.manufacturer?.message}>
              {(ids) => <Input {...ids} {...form.register('manufacturer')} />}
            </Field>
            <Field label="Model" error={e.model?.message}>
              {(ids) => <Input {...ids} {...form.register('model')} />}
            </Field>
            <Field label="Serial number" error={e.serialNumber?.message}>
              {(ids) => <Input {...ids} {...form.register('serialNumber')} className="font-mono" spellCheck={false} />}
            </Field>
            <Field label="Capacity" hint="For example 30 kg, or 0–5000 L/min." error={e.capacity?.message}>
              {(ids) => <Input {...ids} {...form.register('capacity')} />}
            </Field>
            <Field label="Accuracy class" error={e.accuracyClass?.message}>
              {(ids) => <Input {...ids} {...form.register('accuracyClass')} />}
            </Field>
            <Field label="Location" hint="Shop or site address where the instrument is used." error={e.location?.message} className="sm:col-span-2">
              {(ids) => <Textarea {...ids} rows={2} {...form.register('location')} className="min-h-0" />}
            </Field>
          </CardBody>
          <div className="flex justify-end gap-2 border-t border-line px-5 py-4">
            <Button type="button" variant="secondary" onClick={() => navigate(-1)}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {editing ? 'Save changes' : 'Register instrument'}
            </Button>
          </div>
        </form>
      </Card>
    </>
  );
}

const applySchema = z.object({ verificationType: z.enum(VERIFICATION_TYPES), notes: z.string().trim().max(2000) });

function ApplyDialog({ instrument, open, onOpenChange }: { instrument: InstrumentDetail; open: boolean; onOpenChange: (o: boolean) => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const suggested: VerificationType = instrument.hasCertificate ? 'reverification' : 'initial';
  const form = useForm({ resolver: zodResolver(applySchema), defaultValues: { verificationType: suggested, notes: '' } });
  const apply = useMutation({
    mutationFn: (v: z.infer<typeof applySchema>) => api.post<{ id: string; applicationNumber: string }>('/applications', { instrumentId: instrument.id, ...v }),
    onSuccess: (app) => {
      qc.invalidateQueries();
      toast.success(`Application ${app.applicationNumber} submitted`);
      navigate(`/applications/${app.id}`);
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Apply for verification"
      description={`${instrument.manufacturer} ${instrument.model} · ${instrument.serialNumber}`}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button form="apply-form" type="submit" loading={apply.isPending}>
            <Send /> Submit application
          </Button>
        </>
      }
    >
      <form id="apply-form" onSubmit={form.handleSubmit((v) => apply.mutate(v))} className="space-y-4" noValidate>
        <ErrorAlert error={apply.error} />
        <Field label="Verification type">
          {(ids) => (
            <Select {...ids} {...form.register('verificationType')}>
              {VERIFICATION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {VERIFICATION_TYPE_LABEL[t]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Notes for the directorate" optional hint="Access instructions, preferred visit times, recent repairs." error={form.formState.errors.notes?.message}>
          {(ids) => <Textarea {...ids} {...form.register('notes')} />}
        </Field>
      </form>
    </Dialog>
  );
}

export function InstrumentDetailPage() {
  const { id } = useParams();
  const [applyOpen, setApplyOpen] = useState(false);
  const q = useQuery({ queryKey: ['instrument', id], queryFn: () => api.get<InstrumentDetail>(`/instruments/${id}`) });
  if (q.isPending) return <Spinner />;
  if (q.error) return <ErrorAlert error={q.error} />;
  const i = q.data;
  const can = (a: InstrumentDetail['allowedActions'][number]) => i.allowedActions.includes(a);

  return (
    <>
      <PageHeader
        title={`${i.manufacturer} ${i.model}`}
        description={<span className="font-mono">{i.serialNumber}</span>}
        back={{ to: '/instruments', label: 'Instruments' }}
        actions={
          <>
            {can('edit') && (
              <Button asChild variant="secondary">
                <Link to={`/instruments/${i.id}/edit`}>
                  <Pencil /> Edit
                </Link>
              </Button>
            )}
            {can('applyForVerification') && (
              <Button onClick={() => setApplyOpen(true)}>
                <Send /> Apply for verification
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader title="Details" action={<StatusBadge status={i.status} />} />
          <CardBody>
            <DetailList
              items={[
                ['Type', instrumentTypeLabel(i.instrumentType)],
                ['Capacity', i.capacity],
                ['Accuracy class', i.accuracyClass],
                ['Jurisdiction', i.jurisdiction ? `${i.jurisdiction.name} (${i.jurisdiction.code})` : '—'],
                ['Location', i.location],
                ['Owner', i.owner?.organization || i.owner?.fullName || '—'],
                ['Registered', formatDate(i.createdAt)],
                ['Certified', i.hasCertificate ? 'Yes' : 'Not yet'],
              ]}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Applications" />
          {i.applications.length === 0 ? (
            <EmptyState title="No applications yet" />
          ) : (
            <ul className="divide-y divide-line">
              {i.applications.map((a) => (
                <li key={a.id}>
                  <Link to={`/applications/${a.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-canvas/60">
                    <div>
                      <p className="font-mono text-sm">{a.applicationNumber}</p>
                      <p className="text-xs text-ink-3">
                        {VERIFICATION_TYPE_LABEL[a.verificationType]} · {formatDate(a.submittedAt)}
                      </p>
                    </div>
                    <StatusBadge status={a.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {can('applyForVerification') && <ApplyDialog instrument={i} open={applyOpen} onOpenChange={setApplyOpen} />}
    </>
  );
}
