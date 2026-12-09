import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Building2,
  FlaskConical,
  LogOut,
  MapPin,
  QrCode,
  Scale,
  ShieldCheck,
  Store,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

const ROLE_META = {
  merchant: { label: 'Merchant Console', icon: Store, badge: 'bg-sky-500/15 text-sky-300 ring-sky-400/30' },
  officer: { label: 'LMO Field Portal', icon: UserCheck, badge: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/30' },
  lab: { label: 'Accredited Lab Portal', icon: FlaskConical, badge: 'bg-indigo-500/15 text-indigo-300 ring-indigo-400/30' },
  admin: { label: 'Directorate Admin', icon: Building2, badge: 'bg-amber-500/15 text-amber-300 ring-amber-400/30' },
};

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const roleMeta = user ? ROLE_META[user.role] : null;
  const RoleIcon = roleMeta?.icon || ShieldCheck;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-slate-950/95 text-white shadow-md backdrop-blur">
      {/* Subtle statutory top accent bar */}
      <div className="h-1 w-full bg-gradient-to-r from-sky-500 via-blue-600 to-emerald-500" />
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <Link to={user ? `/${user.role}` : '/login'} className="group flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-blue-700 text-white shadow-sm ring-1 ring-white/20 transition group-hover:scale-105">
            <Scale className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-extrabold tracking-tight text-white">
                MetriVerify
              </span>
              <span className="hidden rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sky-300 ring-1 ring-white/10 sm:inline-block">
                LM Act 2009
              </span>
            </div>
            <p className="text-[11px] font-medium text-slate-400">
              {roleMeta ? roleMeta.label : 'Legal Metrology Verification & Tamper-Evident Certification'}
            </p>
          </div>
        </Link>

        <nav className="flex items-center gap-2 sm:gap-3">
          <Link
            to="/verify"
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              location.pathname.startsWith('/verify')
                ? 'bg-sky-500 text-white shadow-sm shadow-sky-500/30'
                : 'bg-slate-900 text-slate-200 ring-1 ring-slate-700 hover:bg-slate-800'
            }`}
          >
            <QrCode className="h-3.5 w-3.5" />
            <span>Public Verify</span>
          </Link>

          {user ? (
            <>
              <Link
                to={`/${user.role}`}
                className="hidden items-center gap-2 rounded-xl bg-slate-900 px-3 py-1.5 text-xs ring-1 ring-slate-700/80 transition hover:bg-slate-800 md:inline-flex"
              >
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ring-1 ${roleMeta.badge}`}
                >
                  <RoleIcon className="h-3 w-3" />
                  {user.role}
                </span>
                <span className="font-semibold text-slate-100">
                  {user.name.split('(')[0].trim()}
                </span>
                <span className="inline-flex items-center gap-0.5 text-[11px] text-slate-400">
                  <MapPin className="h-3 w-3" />
                  {user.jurisdiction}
                </span>
              </Link>
              <button
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/60 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:border-slate-500 hover:bg-slate-800 hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </>
          ) : (
            <Link
              to="/login"
              className="rounded-xl bg-white px-4 py-2 text-xs font-bold text-slate-950 shadow-sm transition hover:bg-slate-100"
            >
              Portal Login
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
