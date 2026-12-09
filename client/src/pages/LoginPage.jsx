import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  FlaskConical,
  Lock,
  Mail,
  QrCode,
  Scale,
  ShieldCheck,
  Store,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

const DEMO_ACCOUNTS = [
  {
    role: 'merchant',
    label: 'Merchant Console',
    desc: 'Register devices & track renewals',
    email: 'merchant@metriverify.in',
    icon: Store,
    accent: 'hover:border-sky-400 hover:bg-sky-50/70',
    iconCls: 'bg-sky-100 text-sky-700',
  },
  {
    role: 'officer',
    label: 'LMO Field Officer',
    desc: 'On-site inspection & photos',
    email: 'officer@metriverify.in',
    icon: UserCheck,
    accent: 'hover:border-emerald-400 hover:bg-emerald-50/70',
    iconCls: 'bg-emerald-100 text-emerald-700',
  },
  {
    role: 'lab',
    label: 'Accredited Lab',
    desc: 'NABL calibration & test logs',
    email: 'lab@metriverify.in',
    icon: FlaskConical,
    accent: 'hover:border-indigo-400 hover:bg-indigo-50/70',
    iconCls: 'bg-indigo-100 text-indigo-700',
  },
  {
    role: 'admin',
    label: 'Directorate Admin',
    desc: 'Jurisdiction queue & approvals',
    email: 'admin@metriverify.in',
    icon: Building2,
    accent: 'hover:border-amber-400 hover:bg-amber-50/70',
    iconCls: 'bg-amber-100 text-amber-700',
  },
];

const HIGHLIGHTS = [
  'HMAC-SHA256 signed QR certificates (EC Level H)',
  'Server-enforced workflow: no cert without photo inspection',
  'Automated 30 / 15 / 0 day expiry sweep & alerts',
];

export default function LoginPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [jurisdiction, setJurisdiction] = useState('Jalandhar-Central');
  const [organization, setOrganization] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const loggedUser =
        mode === 'login'
          ? await login(email, password)
          : await register({ name, email, password, phone, jurisdiction, organization });
      navigate(`/${loggedUser.role}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const quickLogin = async (demoEmail) => {
    setError('');
    setSubmitting(true);
    try {
      const loggedUser = await login(demoEmail, 'MetriVerify@2026');
      navigate(`/${loggedUser.role}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-grid-slate min-h-[calc(100vh-4.25rem)]">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:py-14">
        {/* Left Hero & Role Quick-Access */}
        <div className="space-y-7">
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white/90 px-3.5 py-1.5 text-xs font-semibold text-sky-800 shadow-sm">
            <ShieldCheck className="h-4 w-4 text-sky-600" />
            <span>Legal Metrology Act, 2009 &bull; General Rules, 2011</span>
          </div>

          <div className="space-y-3">
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl lg:text-[2.65rem] lg:leading-[1.12]">
              Tamper-Evident Verification for Weighing &amp; Measuring Instruments
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-slate-600 sm:text-base">
              End-to-end digital governance from merchant registration and field officer
              inspection to HMAC-SHA256 signed QR certificates verified live at the counter.
            </p>
          </div>

          <ul className="space-y-2">
            {HIGHLIGHTS.map((item) => (
              <li key={item} className="flex items-center gap-2.5 text-xs font-medium text-slate-700 sm:text-sm">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          {/* Quick Role Demo Panel */}
          <div className="rounded-2xl border border-slate-200/90 bg-white/95 p-5 shadow-sm backdrop-blur">
            <div className="mb-3.5 flex items-center justify-between">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Interactive Role Portals (1-Click Sign-In)
                </h2>
                <p className="text-[11px] text-slate-400">
                  Seeded sandbox accounts &bull; Password: <code className="font-mono text-slate-600">MetriVerify@2026</code>
                </p>
              </div>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {DEMO_ACCOUNTS.map((acc) => {
                const Icon = acc.icon;
                return (
                  <button
                    key={acc.role}
                    type="button"
                    disabled={submitting}
                    onClick={() => quickLogin(acc.email)}
                    className={`group flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left transition ${acc.accent} disabled:opacity-50`}
                  >
                    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${acc.iconCls}`}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">{acc.label}</span>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-700" />
                      </div>
                      <p className="truncate text-[11px] text-slate-500">{acc.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <Link
              to="/verify"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 shadow-sm transition hover:border-sky-400 hover:bg-sky-50"
            >
              <QrCode className="h-4 w-4 text-sky-600" />
              <span>Open Public Counter Verification (No Login Required)</span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            </Link>
          </div>
        </div>

        {/* Right Auth Card */}
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-200/60 sm:p-8">
          <div className="mb-6">
            <h2 className="text-lg font-extrabold text-slate-900">
              {mode === 'login' ? 'Sign in to MetriVerify' : 'Register Merchant Account'}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {mode === 'login'
                ? 'Access your role-scoped metrology dashboard.'
                : 'Self-registration provisions a Merchant Console account.'}
            </p>
          </div>

          <div className="mb-6 flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${
                mode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Register Merchant
            </button>
          </div>

          {error && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Anita Verma"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      Phone Number
                    </label>
                    <input
                      type="text"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91-98765..."
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      Jurisdiction
                    </label>
                    <select
                      value={jurisdiction}
                      onChange={(e) => setJurisdiction(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                    >
                      <option value="Jalandhar-Central">Jalandhar-Central</option>
                      <option value="Jalandhar-South">Jalandhar-South</option>
                      <option value="Ludhiana-East">Ludhiana-East</option>
                      <option value="Amritsar-North">Amritsar-North</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Business / Establishment Name
                  </label>
                  <input
                    type="text"
                    value={organization}
                    onChange={(e) => setOrganization(e.target.value)}
                    placeholder="Optional trade name"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
              </>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Email Address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@business.in"
                  className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-3.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-3.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-950 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-50"
            >
              {mode === 'login' ? <Scale className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
              <span>
                {submitting
                  ? 'Authenticating...'
                  : mode === 'login'
                  ? 'Sign In to Portal'
                  : 'Create Merchant Account'}
              </span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
