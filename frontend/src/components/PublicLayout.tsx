import { Suspense } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { cn } from '@/lib/cn';
import { ThemeToggle } from '@/lib/theme';
import { Button } from './ui/button';
import { ChatbotWidget } from './ChatbotWidget';
import { Logo } from './Logo';
import { Spinner } from './ui/feedback';

export function PublicLayout() {
  const { session } = useAuth();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-canvas">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-8">
          <Logo />
          <nav aria-label="Site" className="flex items-center gap-1 sm:gap-2">
            <NavLink
              to="/verify"
              className={({ isActive }) =>
                cn('hidden rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors sm:block', isActive ? 'text-ink' : 'text-ink-3 hover:text-ink')
              }
            >
              Verify a certificate
            </NavLink>
            <ThemeToggle className="mr-1 hidden sm:inline-flex" />
            {session ? (
              <Button asChild size="sm">
                <Link to="/dashboard">Dashboard</Link>
              </Button>
            ) : (
              <>
                <Link to="/sign-in" className="rounded-md px-3 py-1.5 text-[13px] font-medium text-ink-2 transition-colors hover:text-ink">
                  Sign in
                </Link>
                <Button asChild size="sm">
                  <Link to="/sign-up">Register</Link>
                </Button>
              </>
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
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-[13px] text-ink-3 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex items-center gap-3">
            <Logo className="text-sm" />
            <span className="hidden sm:inline">Legal metrology verification and certification</span>
          </div>
          <div className="flex items-center gap-5">
            <Link to="/verify" className="hover:text-ink">
              Verify
            </Link>
            <Link to="/sign-up" className="hover:text-ink">
              Register
            </Link>
            <Link to="/sign-in" className="hover:text-ink">
              Sign in
            </Link>
            <ThemeToggle className="sm:hidden" />
          </div>
        </div>
      </footer>
      <ChatbotWidget />
    </div>
  );
}
