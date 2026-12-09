import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useQuery } from '@tanstack/react-query';
import {
  Bell,
  BotMessageSquare,
  ClipboardCheck,
  FileBadge2,
  FlaskConical,
  Gauge,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Scale,
  Timer,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Suspense, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { isApprover, useProfile, useAuth } from '@/auth/AuthProvider';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { ROLE_LABEL } from '@/lib/format';
import type { Profile } from '@/lib/types';
import { ChatbotWidget } from './ChatbotWidget';
import { Spinner } from './ui/feedback';
import { Logo } from './Logo';

type NavItem = { to: string; label: string; icon: LucideIcon; badge?: number };

function navFor(p: Profile, unread: number): NavItem[][] {
  const home: NavItem = { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard };
  switch (p.role) {
    case 'merchant':
      return [
        [
          home,
          { to: '/instruments', label: 'Instruments', icon: Scale },
          { to: '/applications', label: 'Applications', icon: ClipboardCheck },
          { to: '/certificates', label: 'Certificates', icon: FileBadge2 },
          { to: '/reminders', label: 'Reminders', icon: Bell, badge: unread },
        ],
      ];
    case 'officer':
      return [
        [
          home,
          { to: '/applications', label: isApprover(p) ? 'Cases & decisions' : 'My inspections', icon: ClipboardCheck },
          { to: '/certificates', label: 'Certificates', icon: FileBadge2 },
        ],
      ];
    case 'lab':
      return [[home, { to: '/lab-assignments', label: 'Lab assignments', icon: FlaskConical }]];
    case 'admin':
      return [
        [
          home,
          { to: '/applications', label: 'Applications', icon: ClipboardCheck },
          { to: '/instruments', label: 'Instruments', icon: Scale },
          { to: '/certificates', label: 'Certificates', icon: FileBadge2 },
          { to: '/lab-assignments', label: 'Lab assignments', icon: FlaskConical },
        ],
        [
          { to: '/admin/users', label: 'Users', icon: Users },
          { to: '/admin/audit', label: 'Audit log', icon: History },
          { to: '/admin/jobs', label: 'Scheduled jobs', icon: Timer },
          { to: '/admin/chatbot-feedback', label: 'Assistant feedback', icon: BotMessageSquare },
        ],
      ];
  }
}

function SideNav({ groups, onNavigate }: { groups: NavItem[][]; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="space-y-6">
      {groups.map((items, gi) => (
        <ul key={gi} className="space-y-0.5">
          {gi > 0 && <li className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-3">Administration</li>}
          {items.map(({ to, label, icon: Icon, badge }) => (
            <li key={to}>
              <NavLink
                to={to}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                    isActive ? 'bg-brand-soft text-brand-ink' : 'text-ink-2 hover:bg-subtle hover:text-ink'
                  )
                }
              >
                <Icon className="size-4 shrink-0" aria-hidden />
                <span className="flex-1">{label}</span>
                {!!badge && (
                  <span className="rounded-full bg-brand px-1.5 text-[11px] font-semibold text-white" aria-label={`${badge} unread`}>
                    {badge}
                  </span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      ))}
    </nav>
  );
}

function UserMenu({ profile }: { profile: Profile }) {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  return (
    <Dropdown.Root>
      <Dropdown.Trigger className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-subtle" aria-label="Account menu">
        <span className="grid size-8 place-items-center rounded-full bg-brand-soft text-sm font-semibold text-brand-ink">
          {(profile.fullName || profile.email).charAt(0).toUpperCase()}
        </span>
        <span className="hidden min-w-0 sm:block">
          <span className="block max-w-40 truncate text-sm font-medium">{profile.fullName || profile.email}</span>
          <span className="block text-xs text-ink-3">
            {ROLE_LABEL[profile.role]}
            {isApprover(profile) && ' · Approver'}
          </span>
        </span>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={6} className="z-50 min-w-52 rounded-lg border border-line bg-surface p-1 shadow-pop">
          <div className="px-3 py-2 text-xs text-ink-3">{profile.email}</div>
          <Dropdown.Separator className="my-1 h-px bg-line" />
          <Dropdown.Item onSelect={() => navigate('/profile')} className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm outline-none data-highlighted:bg-subtle">
            <UserRound className="size-4" /> Profile
          </Dropdown.Item>
          <Dropdown.Item
            onSelect={() => void signOut().then(() => navigate('/sign-in'))}
            className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm outline-none data-highlighted:bg-subtle"
          >
            <LogOut className="size-4" /> Sign out
          </Dropdown.Item>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

/** Signed-in layout: role-based navigation, account menu and the help assistant. */
export function AppShell() {
  const profile = useProfile();
  const [mobileOpen, setMobileOpen] = useState(false);
  const reminders = useQuery({
    queryKey: ['reminders', 'unread-count'],
    queryFn: () => api.raw<{ unreadCount: number }>('GET', '/reminders?unread=true&pageSize=1'),
    enabled: profile.role === 'merchant',
    refetchInterval: 5 * 60_000,
  });
  const groups = navFor(profile, reminders.data?.unreadCount ?? 0);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15.5rem_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <aside className="hidden border-r border-line bg-surface lg:flex lg:flex-col">
        <div className="flex h-16 items-center px-5">
          <Logo to="/dashboard" />
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <SideNav groups={groups} />
        </div>
        <div className="border-t border-line px-5 py-3 text-xs text-ink-3">
          <a href="/verify" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:text-ink">
            <Gauge className="size-3.5" /> Public verification page
          </a>
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-ink/40" onClick={() => setMobileOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 bg-surface p-4 shadow-pop">
            <div className="mb-4 flex items-center justify-between">
              <Logo to="/dashboard" />
              <button className="rounded-md p-1.5 hover:bg-subtle" onClick={() => setMobileOpen(false)} aria-label="Close menu">
                <X className="size-5" />
              </button>
            </div>
            <SideNav groups={groups} onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>
      )}

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-line bg-canvas/90 px-4 backdrop-blur sm:px-8">
          <div className="flex items-center gap-2 lg:hidden">
            <button className="rounded-md p-1.5 hover:bg-subtle" onClick={() => setMobileOpen(true)} aria-label="Open menu">
              <Menu className="size-5" />
            </button>
            <Logo to="/dashboard" />
          </div>
          <div className="hidden lg:block" />
          <UserMenu profile={profile} />
        </header>
        <main id="main" className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
          <Suspense fallback={<Spinner />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <ChatbotWidget />
    </div>
  );
}
