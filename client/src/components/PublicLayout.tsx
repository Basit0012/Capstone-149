import { Suspense } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from './ui/button';
import { ChatbotWidget } from './ChatbotWidget';
import { Logo } from './Logo';
import { Spinner } from './ui/feedback';

export function PublicLayout() {
  const { session } = useAuth();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-line bg-surface/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-8">
          <Logo />
          <nav aria-label="Site" className="flex items-center gap-1 sm:gap-2">
            <NavLink to="/verify" className={({ isActive }) => `rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'text-brand' : 'text-ink-2 hover:text-ink'}`}>
              Verify a certificate
            </NavLink>
            {session ? (
              <Button asChild size="sm">
                <Link to="/dashboard">Dashboard</Link>
              </Button>
            ) : (
              <Button asChild size="sm" variant="secondary">
                <Link to="/sign-in">Sign in</Link>
              </Button>
            )}
          </nav>
        </div>
      </header>
      <main id="main" className="flex-1">
        <Suspense fallback={<Spinner />}>
          <Outlet />
        </Suspense>
      </main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-6 text-xs text-ink-3 sm:px-8">
          <span>MetriVerify · Legal metrology verification and certification</span>
          <span>Certificates are signed and checked live on every scan.</span>
        </div>
      </footer>
      <ChatbotWidget />
    </div>
  );
}
