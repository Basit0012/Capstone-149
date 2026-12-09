import { useQuery } from '@tanstack/react-query';
import { ArrowRight, type LucideIcon, Bell, ClipboardCheck, FileBadge2, FlaskConical, Gavel, Inbox, Scale, Stamp } from 'lucide-react';
import { Link } from 'react-router';
import { isApprover, useProfile } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { EmptyState, ErrorAlert, Spinner } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { api } from '@/lib/api';
import { formatDate, instrumentLabel } from '@/lib/format';
import type { Application, Certificate, LabAssignment, Profile } from '@/lib/types';

type Tile = { label: string; icon: LucideIcon; to: string; query: () => Promise<number> };

const count = (path: string, q: Record<string, string | number | boolean>) => async () =>
  (await api.list(path, { ...q, pageSize: 1 })).page.total;

function tilesFor(p: Profile): Tile[] {
  if (p.role === 'merchant')
    return [
      { label: 'Instruments', icon: Scale, to: '/instruments', query: count('/instruments', {}) },
      { label: 'Open applications', icon: ClipboardCheck, to: '/applications?status=SUBMITTED,ASSIGNED,INSPECTED,APPROVED', query: count('/applications', { status: 'SUBMITTED,ASSIGNED,INSPECTED,APPROVED' }) },
      { label: 'Expiring within 30 days', icon: FileBadge2, to: '/certificates?expiring=30', query: count('/certificates', { expiringWithinDays: 30, status: 'VALID,EXPIRING_SOON' }) },
      { label: 'Unread reminders', icon: Bell, to: '/reminders', query: async () => (await api.raw<{ unreadCount: number }>('GET', '/reminders?unread=true&pageSize=1')).unreadCount },
    ];
  if (p.role === 'lab')
    return [{ label: 'Awaiting your report', icon: FlaskConical, to: '/lab-assignments?status=ASSIGNED', query: count('/lab-assignments', { status: 'ASSIGNED' }) }];
  if (p.role === 'officer') {
    const t: Tile[] = [{ label: 'Inspections to record', icon: ClipboardCheck, to: '/applications?assignedToMe=true&status=ASSIGNED', query: count('/applications', { assignedToMe: true, status: 'ASSIGNED' }) }];
    if (isApprover(p)) {
      t.push(
        { label: 'Awaiting decision', icon: Gavel, to: '/applications?status=INSPECTED', query: count('/applications', { status: 'INSPECTED' }) },
        { label: 'Approved, to certify', icon: Stamp, to: '/applications?status=APPROVED', query: count('/applications', { status: 'APPROVED' }) }
      );
    }
    return t;
  }
  return [
    { label: 'Awaiting assignment', icon: Inbox, to: '/applications?status=SUBMITTED', query: count('/applications', { status: 'SUBMITTED' }) },
    { label: 'Awaiting decision', icon: Gavel, to: '/applications?status=INSPECTED', query: count('/applications', { status: 'INSPECTED' }) },
    { label: 'Approved, to certify', icon: Stamp, to: '/applications?status=APPROVED', query: count('/applications', { status: 'APPROVED' }) },
    { label: 'Expiring within 30 days', icon: FileBadge2, to: '/certificates?expiring=30', query: count('/certificates', { expiringWithinDays: 30, status: 'VALID,EXPIRING_SOON' }) },
  ];
}

function StatTile({ tile }: { tile: Tile }) {
  const q = useQuery({ queryKey: ['dashboard', tile.label], queryFn: tile.query });
  const Icon = tile.icon;
  return (
    <Link
      to={tile.to}
      className="group relative overflow-hidden rounded-card border border-line bg-surface p-4 shadow-card transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-pop"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] font-medium text-ink-3">{tile.label}</span>
        <span className="grid size-7 place-items-center rounded-md border border-line bg-subtle text-ink-3 transition-colors group-hover:text-brand">
          <Icon className="size-3.5" aria-hidden />
        </span>
      </div>
      <p className="mt-4 text-[28px] leading-none font-semibold tabular-nums tracking-tight">
        {q.isPending ? <span className="inline-block h-7 w-10 animate-pulse rounded-md bg-subtle align-middle" /> : q.isError ? '!' : q.data}
      </p>
      <span className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-ink-3 transition-colors group-hover:text-brand">
        View all <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

function RecentApplications({ title, query, empty }: { title: string; query: Record<string, string | number | boolean>; empty: string }) {
  const q = useQuery({ queryKey: ['applications', 'recent', query], queryFn: () => api.list<Application>('/applications', { ...query, pageSize: 6 }) });
  return (
    <Card>
      <CardHeader
        title={title}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link to={`/applications?${new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]))}`}>See all</Link>
          </Button>
        }
      />
      {q.isPending ? (
        <Spinner />
      ) : q.error ? (
        <div className="p-5"><ErrorAlert error={q.error} /></div>
      ) : q.data.data.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <ul className="divide-y divide-line">
          {q.data.data.map((a) => (
            <li key={a.id}>
              <Link to={`/applications/${a.id}`} className="flex items-center justify-between gap-4 px-5 py-3 transition-colors hover:bg-subtle/60">
                <div className="min-w-0">
                  <p className="font-mono text-sm font-medium">{a.applicationNumber}</p>
                  <p className="truncate text-xs text-ink-3">{instrumentLabel(a.instrument)}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="hidden text-xs text-ink-3 sm:inline">{formatDate(a.updatedAt)}</span>
                  <StatusBadge status={a.status} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function LabQueue() {
  const q = useQuery({ queryKey: ['lab-assignments', 'dash'], queryFn: () => api.list<LabAssignment>('/lab-assignments', { status: 'ASSIGNED', pageSize: 6 }) });
  return (
    <Card>
      <CardHeader title="Waiting for your report" />
      {q.isPending ? <Spinner /> : q.data?.data.length ? (
        <ul className="divide-y divide-line">
          {q.data.data.map((l) => (
            <li key={l.id}>
              <Link to={`/lab-assignments/${l.id}`} className="flex justify-between px-5 py-3 text-sm transition-colors hover:bg-subtle/60">
                <span className="font-mono">{l.application?.applicationNumber}</span>
                <span className="text-ink-3">{instrumentLabel(l.instrument)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="Nothing waiting" />
      )}
    </Card>
  );
}

function ExpiringCertificates() {
  const q = useQuery({
    queryKey: ['certificates', 'expiring-dash'],
    queryFn: () => api.list<Certificate>('/certificates', { expiringWithinDays: 30, status: 'VALID,EXPIRING_SOON', pageSize: 5 }),
  });
  if (!q.data?.data.length) return null;
  return (
    <Card>
      <CardHeader title="Certificates expiring soon" description="Apply for reverification before the expiry date." />
      <ul className="divide-y divide-line">
        {q.data.data.map((c) => (
          <li key={c.id}>
            <Link to={`/certificates/${c.id}`} className="flex items-center justify-between gap-3 px-5 py-3 text-sm transition-colors hover:bg-subtle/60">
              <span className="font-mono">{c.certificateNumber}</span>
              <span className="text-ink-3">expires {formatDate(c.expiryDate)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function DashboardPage() {
  const profile = useProfile();
  const tiles = tilesFor(profile);
  const first = profile.fullName.split(' ')[0] || 'there';
  return (
    <>
      <PageHeader
        title={`Welcome, ${first}`}
        description={new Intl.DateTimeFormat('en-IN', { dateStyle: 'full', timeZone: 'Asia/Kolkata' }).format(new Date())}
        actions={
          profile.role === 'merchant' && (
            <Button asChild>
              <Link to="/instruments/new">Register instrument</Link>
            </Button>
          )
        }
      />
      <div className={`grid gap-3 sm:grid-cols-2 ${tiles.length >= 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
        {tiles.map((t) => (
          <StatTile key={t.label} tile={t} />
        ))}
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        {profile.role === 'merchant' && (
          <>
            <RecentApplications title="Recent applications" query={{}} empty="No applications yet. Register an instrument to apply." />
            <ExpiringCertificates />
          </>
        )}
        {profile.role === 'officer' && (
          <>
            <RecentApplications title="Your inspection queue" query={{ assignedToMe: true, status: 'ASSIGNED' }} empty="No inspections waiting." />
            {isApprover(profile) && <RecentApplications title="Awaiting decision" query={{ status: 'INSPECTED' }} empty="No cases waiting for a decision." />}
          </>
        )}
        {profile.role === 'lab' && <LabQueue />}
        {profile.role === 'admin' && (
          <>
            <RecentApplications title="Awaiting assignment" query={{ status: 'SUBMITTED', sort: 'oldest' }} empty="Every application has an officer." />
            <RecentApplications title="Awaiting decision" query={{ status: 'INSPECTED', sort: 'oldest' }} empty="No cases waiting for a decision." />
          </>
        )}
      </div>
    </>
  );
}
