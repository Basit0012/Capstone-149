import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useProfile } from '@/auth/AuthProvider';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState, ErrorAlert, Spinner } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/page';
import { Pagination, Table, Td, Th, Tr } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';
import { ROLE_LABEL } from '@/lib/format';
import { useUrlState } from '@/lib/hooks';
import type { Profile, UserRole } from '@/lib/types';
import { useJurisdictions } from '../merchant/InstrumentsPages';

const inviteSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Enter a valid email'),
    fullName: z.string().trim().min(2, 'Enter the full name').max(120),
    role: z.enum(['officer', 'lab', 'admin']),
    jurisdictionId: z.string(),
    organization: z.string().trim().max(160),
    canApprove: z.boolean(),
  })
  .refine((v) => v.role !== 'officer' || !!v.jurisdictionId, { path: ['jurisdictionId'], message: 'Officers need a jurisdiction' })
  .refine((v) => !v.canApprove || v.role !== 'lab', { path: ['canApprove'], message: 'Laboratories cannot hold approval authority' });

function InviteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const jurisdictions = useJurisdictions();
  const form = useForm({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: '', fullName: '', role: 'officer' as const, jurisdictionId: '', organization: '', canApprove: false },
  });
  const invite = useMutation({
    mutationFn: (v: z.infer<typeof inviteSchema>) => api.post<Profile>('/admin/users', { ...v, jurisdictionId: v.jurisdictionId || null }),
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ['users'] });
      toast.success(`Invitation sent to ${p.email}`);
      form.reset();
      onOpenChange(false);
    },
    onError: (err) => {
      if (err instanceof ApiError) for (const d of err.details) form.setError(d.path as 'email', { message: d.message });
    },
  });
  const e = form.formState.errors;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Invite a staff member"
      description="They receive an email to set their password. Merchants register themselves."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button form="invite-form" type="submit" loading={invite.isPending}>
            Send invitation
          </Button>
        </>
      }
    >
      <form id="invite-form" noValidate onSubmit={form.handleSubmit((v) => invite.mutate(v))} className="grid gap-4 sm:grid-cols-2">
        <ErrorAlert error={invite.error} className="sm:col-span-2" />
        <Field label="Full name" error={e.fullName?.message}>
          {(ids) => <Input {...ids} {...form.register('fullName')} />}
        </Field>
        <Field label="Email" error={e.email?.message}>
          {(ids) => <Input {...ids} type="email" {...form.register('email')} />}
        </Field>
        <Field label="Role" error={e.role?.message}>
          {(ids) => (
            <Select {...ids} {...form.register('role')}>
              <option value="officer">{ROLE_LABEL.officer}</option>
              <option value="lab">{ROLE_LABEL.lab}</option>
              <option value="admin">{ROLE_LABEL.admin}</option>
            </Select>
          )}
        </Field>
        <Field label="Jurisdiction" optional={form.watch('role') !== 'officer'} error={e.jurisdictionId?.message}>
          {(ids) => (
            <Select {...ids} {...form.register('jurisdictionId')}>
              <option value="">None</option>
              {jurisdictions.data?.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Organisation" optional className="sm:col-span-2" error={e.organization?.message}>
          {(ids) => <Input {...ids} {...form.register('organization')} />}
        </Field>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" {...form.register('canApprove')} className="mt-0.5 accent-brand" />
          <span>
            Approval authority
            <span className="block text-xs text-ink-3">Can decide applications and issue certificates (officers: own jurisdiction only).</span>
            {e.canApprove && <span className="block text-xs text-bad">{e.canApprove.message}</span>}
          </span>
        </label>
      </form>
    </Dialog>
  );
}

function AccessDialog({ user, onClose }: { user: Profile; onClose: () => void }) {
  const qc = useQueryClient();
  const jurisdictions = useJurisdictions();
  const [role, setRole] = useState<UserRole>(user.role);
  const [canApprove, setCanApprove] = useState(user.canApprove);
  const [jurisdictionId, setJurisdictionId] = useState(user.jurisdictionId ?? '');
  const [accountStatus, setAccountStatus] = useState(user.accountStatus);
  const save = useMutation({
    mutationFn: () => api.patch<Profile>(`/admin/users/${user.id}/access`, { role, canApprove, jurisdictionId: jurisdictionId || null, accountStatus }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      toast.success('Access updated');
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Access for ${user.fullName || user.email}`}
      description="Changes take effect on their next request and are recorded in the audit log."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <ErrorAlert error={save.error} className="sm:col-span-2" />
        <Field label="Role">
          {(ids) => (
            <Select {...ids} value={role} onChange={(e) => setRole(e.target.value as UserRole)}>
              {(Object.keys(ROLE_LABEL) as UserRole[]).map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Account">
          {(ids) => (
            <Select {...ids} value={accountStatus} onChange={(e) => setAccountStatus(e.target.value as Profile['accountStatus'])}>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </Select>
          )}
        </Field>
        <Field label="Jurisdiction" className="sm:col-span-2">
          {(ids) => (
            <Select {...ids} value={jurisdictionId} onChange={(e) => setJurisdictionId(e.target.value)}>
              <option value="">None</option>
              {jurisdictions.data?.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={canApprove} onChange={(e) => setCanApprove(e.target.checked)} className="accent-brand" />
          Approval authority
        </label>
      </div>
    </Dialog>
  );
}

export function UsersPage() {
  const me = useProfile();
  const { values, page, set } = useUrlState(['role', 'q'] as const);
  const [search, setSearch] = useState(values.q);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editing, setEditing] = useState<Profile | null>(null);
  const q = useQuery({ queryKey: ['users', values, page], queryFn: () => api.list<Profile>('/admin/users', { ...values, page, pageSize: 25 }) });

  return (
    <>
      <PageHeader
        title="Users"
        description="Staff accounts, roles and approval authority."
        actions={
          <Button onClick={() => setInviteOpen(true)}>
            <UserPlus /> Invite staff
          </Button>
        }
      />
      <Card>
        <form
          role="search"
          className="flex flex-wrap gap-3 border-b border-line p-4"
          onSubmit={(e) => {
            e.preventDefault();
            set({ q: search.trim() });
          }}
        >
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
            <Input aria-label="Search users" placeholder="Name or email" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
          </div>
          <Select aria-label="Role" value={values.role} onChange={(e) => set({ role: e.target.value })} className="w-48">
            <option value="">All roles</option>
            {(Object.keys(ROLE_LABEL) as UserRole[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </Select>
        </form>
        {q.isPending ? (
          <Spinner />
        ) : q.error ? (
          <div className="p-5"><ErrorAlert error={q.error} /></div>
        ) : q.data.data.length === 0 ? (
          <EmptyState icon={Users} title="No users match" />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Name</Th>
                  <Th>Role</Th>
                  <Th className="hidden md:table-cell">Status</Th>
                  <Th className="text-right">Access</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.data.map((u) => (
                  <Tr key={u.id}>
                    <Td>
                      <p className="font-medium">{u.fullName || '—'}</p>
                      <p className="text-xs text-ink-3">{u.email}</p>
                    </Td>
                    <Td>
                      <span className="text-sm">{ROLE_LABEL[u.role]}</span>
                      {u.canApprove && <Badge tone="info" className="ml-2">Approver</Badge>}
                    </Td>
                    <Td className="hidden md:table-cell"><StatusBadge status={u.accountStatus} /></Td>
                    <Td className="text-right">
                      {u.id !== me.id && (
                        <Button size="sm" variant="secondary" onClick={() => setEditing(u)}>
                          Change
                        </Button>
                      )}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination {...q.data.page} onPage={(p) => set({ page: p })} />
          </>
        )}
      </Card>
      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} />
      {editing && <AccessDialog user={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
