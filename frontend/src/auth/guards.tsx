import { ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorAlert, Spinner } from '@/components/ui/feedback';
import type { UserRole } from '@/lib/types';
import { useAuth } from './AuthProvider';

/**
 * Client-side route guard. It only decides what to SHOW; the API enforces
 * every permission again, so hiding a page is never the security boundary.
 */
export function RequireAuth({ roles, approver, children }: { roles?: readonly UserRole[]; approver?: boolean; children: ReactNode }) {
  const { initialising, session, profile, profileLoading, profileError, signOut } = useAuth();
  const location = useLocation();

  if (initialising || profileLoading) return <Spinner label="Loading your account" className="min-h-[50vh]" />;
  if (!session) return <Navigate to={`/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (!profile) {
    return (
      <div className="mx-auto max-w-md space-y-4 py-16">
        <ErrorAlert error={profileError ?? new Error('Your profile could not be loaded.')} />
        <Button variant="secondary" onClick={() => void signOut()}>
          Sign out
        </Button>
      </div>
    );
  }
  const roleOk = !roles || roles.includes(profile.role);
  const approverOk = !approver || (profile.canApprove && (profile.role === 'admin' || profile.role === 'officer'));
  if (!roleOk || !approverOk) return <Forbidden />;
  return <>{children}</>;
}

export function Forbidden() {
  return (
    <EmptyState
      icon={ShieldAlert}
      title="You do not have access to this page"
      action={
        <Button asChild variant="secondary">
          <Link to="/dashboard">Go to your dashboard</Link>
        </Button>
      }
    >
      Your account’s role does not include this area. Ask an administrator if you think this is wrong.
    </EmptyState>
  );
}
