import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, ImageOff, Save, Send, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader, DetailList } from '@/components/ui/card';
import { Alert, ErrorAlert, Spinner } from '@/components/ui/feedback';
import { Field, Input, Textarea } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/page';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatBytes, formatDate, formatDateTime, todayIst } from '@/lib/format';
import { checkPhoto, uploadInspectionPhoto } from '@/lib/photos';
import type { ChecklistAnswer, InspectionForm, InspectionView } from '@/lib/types';

type Draft = {
  inspectionDate: string;
  result: '' | 'PASS' | 'FAIL';
  remarks: string;
  checklist: Record<string, ChecklistAnswer | ''>;
  observations: Record<string, string>;
};

const ANSWER_LABEL: Record<ChecklistAnswer, string> = { pass: 'Pass', fail: 'Fail', na: 'N/A' };

function toBody(d: Draft) {
  return {
    inspectionDate: d.inspectionDate || null,
    result: d.result || null,
    remarks: d.remarks,
    checklist: Object.fromEntries(Object.entries(d.checklist).filter(([, v]) => v)),
    observations: Object.fromEntries(Object.entries(d.observations).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()])),
  };
}

function Photos({ view, onChange }: { view: InspectionView; onChange: (v: InspectionView) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [errors, setErrors] = useState<string[]>([]);
  const appId = view.application.id;
  const remove = useMutation({
    mutationFn: (photoId: string) => api.del<InspectionView>(`/applications/${appId}/inspection/photos/${photoId}`),
    onSuccess: onChange,
  });

  async function onFiles(files: FileList | null) {
    if (!files) return;
    const errs: string[] = [];
    for (const file of Array.from(files)) {
      const problem = checkPhoto(file);
      if (problem) {
        errs.push(problem);
        continue;
      }
      setUploading((n) => n + 1);
      try {
        onChange(await uploadInspectionPhoto(appId, file));
      } catch (err) {
        errs.push(`${file.name}: ${err instanceof Error ? err.message : 'upload failed'}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    setErrors(errs);
    if (fileRef.current) fileRef.current.value = '';
  }

  return (
    <Card>
      <CardHeader
        title="Photographs"
        description="At least one, up to 10. Show the instrument, its serial plate and the seals. JPEG, PNG or WebP, 10 MB each."
        action={
          view.canEdit && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                multiple
                className="sr-only"
                id="photo-input"
                data-testid="photo-input"
                onChange={(e) => void onFiles(e.target.files)}
              />
              <Button asChild variant="secondary" size="sm">
                <label htmlFor="photo-input" className="cursor-pointer">
                  <Camera /> Add photos
                </label>
              </Button>
            </>
          )
        }
      />
      <CardBody className="space-y-3">
        {errors.length > 0 && (
          <Alert tone="danger" title="Some photos were not added">
            <ul className="list-disc pl-4">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </Alert>
        )}
        <ErrorAlert error={remove.error} />
        {uploading > 0 && <Spinner label={`Uploading ${uploading} photo${uploading > 1 ? 's' : ''}`} className="py-4" />}
        {view.photos.length === 0 && uploading === 0 ? (
          <p className="text-sm text-ink-3">No photographs yet.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {view.photos.map((p) => (
              <li key={p.id} className="overflow-hidden rounded-lg border border-line bg-canvas">
                {p.url ? (
                  <a href={p.url} target="_blank" rel="noreferrer">
                    <img src={p.url} alt={p.caption || 'Inspection photograph'} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                  </a>
                ) : (
                  <div className="grid aspect-[4/3] place-items-center text-ink-3">
                    <ImageOff className="size-5" />
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs text-ink-3">
                  <span>{formatBytes(p.sizeBytes)}{p.capturedAt ? ` · ${formatDate(p.capturedAt)}` : ''}</span>
                  {view.canEdit && (
                    <button className="rounded p-1 hover:bg-bad-soft hover:text-bad" aria-label="Remove photo" onClick={() => remove.mutate(p.id)}>
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

function ReadOnly({ view, form }: { view: InspectionView; form: InspectionForm }) {
  const i = view.inspection;
  if (!i) return <Alert tone="info" title="No inspection recorded yet" />;
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title={`Inspection · attempt ${i.attemptNo}`} action={<div className="flex gap-2"><StatusBadge status={i.status} />{i.result && <StatusBadge status={i.result} />}</div>} />
        <CardBody className="space-y-5">
          <DetailList items={[['Inspection date', formatDate(i.inspectionDate)], ['Submitted', formatDateTime(i.submittedAt)]]} />
          <div>
            <h3 className="mb-2 text-sm font-semibold">Checklist</h3>
            <ul className="divide-y divide-line rounded-lg border border-line">
              {form.checklist.map((c) => (
                <li key={c.key} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span>{c.label}</span>
                  <span className={cn('font-medium', i.checklist[c.key] === 'fail' ? 'text-bad' : i.checklist[c.key] === 'pass' ? 'text-ok' : 'text-ink-3')}>
                    {i.checklist[c.key] ? ANSWER_LABEL[i.checklist[c.key]!] : '—'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <DetailList items={form.observations.map((o) => [o.label, i.observations[o.key] || '—'] as [string, string])} />
          {i.remarks && (
            <div>
              <h3 className="mb-1 text-sm font-semibold">Remarks</h3>
              <p className="text-sm text-ink-2">{i.remarks}</p>
            </div>
          )}
        </CardBody>
      </Card>
      <Photos view={view} onChange={() => undefined} />
    </div>
  );
}

export function InspectionPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const formDef = useQuery({ queryKey: ['inspection-form'], queryFn: () => api.get<InspectionForm>('/reference/inspection-form'), staleTime: Infinity });
  const viewQ = useQuery({ queryKey: ['inspection', id], queryFn: () => api.get<InspectionView>(`/applications/${id}/inspection`) });
  const setView = (v: InspectionView) => qc.setQueryData(['inspection', id], v);

  const form = useForm<Draft>({ defaultValues: { inspectionDate: todayIst(), result: '', remarks: '', checklist: {}, observations: {} } });
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    // Fill the form once, from the first load. A draft created later (the
    // first photo upload creates one) must not wipe what the officer typed.
    if (!viewQ.data || loadedFor.current) return;
    const ins = viewQ.data.inspection;
    loadedFor.current = ins?.id ?? 'none';
    if (ins) {
      form.reset({
        inspectionDate: ins.inspectionDate ?? todayIst(),
        result: ins.result ?? '',
        remarks: ins.remarks,
        checklist: ins.checklist,
        observations: ins.observations,
      });
    }
  }, [viewQ.data, form]);

  const save = useMutation({
    mutationFn: (d: Draft) => api.put<InspectionView>(`/applications/${id}/inspection`, toBody(d)),
    onSuccess: (v) => {
      setView(v);
      form.reset(form.getValues());
      toast.success('Draft saved');
    },
  });
  const submit = useMutation({
    mutationFn: async (d: Draft) => {
      setView(await api.put<InspectionView>(`/applications/${id}/inspection`, toBody(d)));
      return api.post(`/applications/${id}/inspection/submit`);
    },
    onSuccess: () => {
      qc.invalidateQueries();
      toast.success('Inspection submitted');
      navigate(`/applications/${id}`);
    },
    onError: () => void viewQ.refetch(),
  });

  if (formDef.isPending || viewQ.isPending) return <Spinner />;
  if (formDef.error || viewQ.error) return <ErrorAlert error={formDef.error ?? viewQ.error} />;
  const view = viewQ.data;
  const def = formDef.data;
  const back = { to: `/applications/${id}`, label: 'Back to case' };

  if (!view.canEdit) {
    return (
      <>
        <PageHeader title="Inspection record" back={back} />
        <ReadOnly view={view} form={def} />
      </>
    );
  }

  const submitErrors = submit.error instanceof ApiError ? submit.error.details : [];
  const missing = submitErrors.length ? submitErrors : view.missing;

  return (
    <>
      <PageHeader
        title="Record inspection"
        description="Saved as a draft until you submit. After submission the record and photographs cannot be changed."
        back={back}
      />
      <form noValidate onSubmit={form.handleSubmit((d) => submit.mutate(d))} className="space-y-6">
        <ErrorAlert error={save.error} />
        {submit.error && !(submit.error instanceof ApiError && submit.error.details.length) && <ErrorAlert error={submit.error} />}

        <Card>
          <CardHeader title="Visit" />
          <CardBody className="grid gap-5 sm:grid-cols-2">
            <Field label="Inspection date">
              {(ids) => <Input {...ids} type="date" max={todayIst()} {...form.register('inspectionDate')} />}
            </Field>
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Overall result</legend>
              <div className="flex gap-2">
                {(['PASS', 'FAIL'] as const).map((r) => (
                  <label
                    key={r}
                    className={cn(
                      'flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium',
                      form.watch('result') === r ? (r === 'PASS' ? 'border-ok bg-ok-soft text-ok' : 'border-bad bg-bad-soft text-bad') : 'border-line-strong hover:bg-canvas'
                    )}
                  >
                    <input type="radio" value={r} {...form.register('result')} className="sr-only" />
                    {r === 'PASS' ? 'Pass' : 'Fail'}
                  </label>
                ))}
              </div>
            </fieldset>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Checklist" description="Answer every item. Use N/A only where the test does not apply to this instrument." />
          <div className="divide-y divide-line">
            {def.checklist.map((c) => (
              <fieldset key={c.key} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <legend className="sr-only">{c.label}</legend>
                <span className="text-sm" aria-hidden>
                  {c.label}
                </span>
                <div className="flex gap-1">
                  {def.answers.map((a) => (
                    <label
                      key={a}
                      className={cn(
                        'cursor-pointer rounded-md border px-3 py-1 text-xs font-medium',
                        form.watch(`checklist.${c.key}`) === a
                          ? a === 'pass'
                            ? 'border-ok bg-ok-soft text-ok'
                            : a === 'fail'
                              ? 'border-bad bg-bad-soft text-bad'
                              : 'border-ink-3 bg-subtle text-ink'
                          : 'border-line-strong text-ink-2 hover:bg-canvas'
                      )}
                    >
                      <input type="radio" value={a} {...form.register(`checklist.${c.key}`)} className="sr-only" aria-label={`${c.label}: ${ANSWER_LABEL[a]}`} />
                      {ANSWER_LABEL[a]}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader title="Observations" description="Record the limits you applied and what you measured. MetriVerify does not set limits." />
          <CardBody className="grid gap-5 sm:grid-cols-2">
            {def.observations.map((o) => (
              <Field key={o.key} label={o.label} optional={!o.required}>
                {(ids) => <Input {...ids} maxLength={200} {...form.register(`observations.${o.key}`)} />}
              </Field>
            ))}
            <Field label="Remarks" hint="Required when the result is Fail; the merchant will see them." className="sm:col-span-2">
              {(ids) => <Textarea {...ids} maxLength={4000} {...form.register('remarks')} />}
            </Field>
          </CardBody>
        </Card>

        <Photos view={view} onChange={setView} />

        {missing.length > 0 && (
          <Alert tone={submitErrors.length ? 'danger' : 'warning'} title="Before you can submit">
            <ul className="list-disc pl-4">
              {missing.map((m, i) => (
                <li key={i}>{m.message}</li>
              ))}
            </ul>
            {!submitErrors.length && <p className="mt-1 text-xs">This list updates when you save the draft.</p>}
          </Alert>
        )}

        <div className="sticky bottom-0 -mx-4 flex justify-end gap-2 border-t border-line bg-canvas/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-card sm:border">
          <Button type="button" variant="secondary" loading={save.isPending} onClick={form.handleSubmit((d) => save.mutate(d))}>
            <Save /> Save draft
          </Button>
          <Button type="submit" loading={submit.isPending}>
            <Send /> Submit inspection
          </Button>
        </div>
      </form>
    </>
  );
}
