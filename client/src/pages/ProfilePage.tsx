import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { isApprover, useProfile } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader, DetailList } from '@/components/ui/card';
import { ErrorAlert } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/page';
import { api } from '@/lib/api';
import { formatDate, ROLE_LABEL } from '@/lib/format';
import type { Profile } from '@/lib/types';

const schema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name').max(120),
  phone: z.string().trim().regex(/^(\+?[0-9 -]{7,20})?$/, 'Enter a valid phone number'),
  organization: z.string().trim().max(160),
});

export function ProfilePage() {
  const profile = useProfile();
  const qc = useQueryClient();
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { fullName: profile.fullName, phone: profile.phone ?? '', organization: profile.organization },
  });
  const save = useMutation({
    mutationFn: (v: z.infer<typeof schema>) => api.patch<Profile>('/me', { ...v, phone: v.phone || null }),
    onSuccess: (p) => {
      qc.setQueryData(['me', p.id], p);
      form.reset({ fullName: p.fullName, phone: p.phone ?? '', organization: p.organization });
      toast.success('Profile saved');
    },
  });
  const e = form.formState.errors;
  return (
    <>
      <PageHeader title="Your profile" />
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader title="Contact details" description={profile.role === 'merchant' ? 'Your business name appears on public verification results.' : undefined} />
          <form noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))}>
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <ErrorAlert error={save.error} className="sm:col-span-2" />
              <Field label="Full name" error={e.fullName?.message}>
                {(ids) => <Input {...ids} {...form.register('fullName')} />}
              </Field>
              <Field label="Phone" optional error={e.phone?.message}>
                {(ids) => <Input {...ids} type="tel" {...form.register('phone')} />}
              </Field>
              <Field label={profile.role === 'merchant' ? 'Business name' : 'Organisation'} optional className="sm:col-span-2" error={e.organization?.message}>
                {(ids) => <Input {...ids} {...form.register('organization')} />}
              </Field>
            </CardBody>
            <div className="flex justify-end border-t border-line px-5 py-3">
              <Button type="submit" loading={save.isPending} disabled={!form.formState.isDirty}>
                Save
              </Button>
            </div>
          </form>
        </Card>
        <Card className="self-start">
          <CardHeader title="Account" description="Set by the directorate." />
          <CardBody className="space-y-4">
            <DetailList
              className="sm:grid-cols-1"
              items={[
                ['Email', profile.email],
                ['Role', ROLE_LABEL[profile.role]],
                ['Approval authority', isApprover(profile) ? 'Yes' : 'No'],
                ['Member since', formatDate(profile.createdAt)],
              ]}
            />
            <Link to="/forgot-password" className="text-sm font-medium text-brand hover:underline">
              Change password
            </Link>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
