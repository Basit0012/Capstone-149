import React from 'react';

export default function StatCard({ title, value, subtitle, icon: Icon, tone = 'slate' }) {
  const tones = {
    slate: {
      iconBg: 'bg-slate-100 text-slate-700 ring-slate-200',
      accent: 'from-slate-500 to-slate-600',
    },
    emerald: {
      iconBg: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
      accent: 'from-emerald-500 to-teal-600',
    },
    amber: {
      iconBg: 'bg-amber-50 text-amber-700 ring-amber-200',
      accent: 'from-amber-500 to-orange-500',
    },
    rose: {
      iconBg: 'bg-rose-50 text-rose-700 ring-rose-200',
      accent: 'from-rose-500 to-red-600',
    },
    sky: {
      iconBg: 'bg-sky-50 text-sky-700 ring-sky-200',
      accent: 'from-sky-500 to-blue-600',
    },
  };

  const t = tones[tone] || tones.slate;

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm transition hover:shadow-md">
      <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${t.accent} opacity-80`} />
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{title}</p>
          <p className="mt-2 text-3xl font-extrabold tracking-tight tabular-nums text-slate-900">
            {value}
          </p>
          {subtitle && <p className="mt-1 text-xs font-medium text-slate-500">{subtitle}</p>}
        </div>
        {Icon && (
          <div className={`rounded-xl p-2.5 ring-1 ${t.iconBg}`}>
            <Icon className="h-5 w-5" />
          </div>
        )}
      </div>
    </div>
  );
}
