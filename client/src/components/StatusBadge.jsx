import React from 'react';

const STYLES = {
  VALID: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  verified: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  approved: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  PASS: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  EXPIRING_SOON: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  expiring_soon: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  assigned: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  inspected: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  submitted: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  registered: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  pending_verification: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  EXPIRED: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  expired: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  rejected: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  FAIL: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  REVOKED: 'bg-red-100 text-red-800 ring-red-600/30',
  revoked: 'bg-red-100 text-red-800 ring-red-600/30',
  INVALID: 'bg-red-600 text-white ring-red-700',
};

export default function StatusBadge({ status }) {
  const cls = STYLES[status] || 'bg-slate-100 text-slate-700 ring-slate-500/20';
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide ring-1 ring-inset ${cls}`}
    >
      {String(status || '').replace(/_/g, ' ')}
    </span>
  );
}
