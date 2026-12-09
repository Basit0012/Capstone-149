import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Play,
  QrCode,
  Scale,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, downloadPdfBlob } from '../api/client.js';
import StatCard from '../components/StatCard.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import CertificateModal from '../components/CertificateModal.jsx';

export default function AdminDashboard() {
  const [overview, setOverview] = useState(null);
  const [applications, setApplications] = useState([]);
  const [officers, setOfficers] = useState([]);
  const [certificates, setCertificates] = useState([]);
  const [assigneeSelection, setAssigneeSelection] = useState({});
  const [selectedCert, setSelectedCert] = useState(null);
  const [reviewApp, setReviewApp] = useState(null);
  const [decisionNotes, setDecisionNotes] = useState('');
  const [autoDownloadPdf, setAutoDownloadPdf] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [ovRes, appRes, offRes, certRes] = await Promise.all([
        apiRequest('/api/admin/overview'),
        apiRequest('/api/applications'),
        apiRequest('/api/admin/officers'),
        apiRequest('/api/certificates'),
      ]);
      setOverview(ovRes);
      setApplications(appRes.applications);
      setOfficers(offRes.officers);
      setCertificates(certRes.certificates);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleAssign = async (appId) => {
    const officerId = assigneeSelection[appId];
    if (!officerId) {
      setError('Please select an officer or laboratory before assigning.');
      return;
    }
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/applications/${appId}/assign`, {
        method: 'PATCH',
        body: { officerId },
      });
      setNotice('Application assigned successfully.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDecision = async (appId, decision, customNotes) => {
    setError('');
    setNotice('');
    try {
      const res = await apiRequest(`/api/applications/${appId}/decision`, {
        method: 'PATCH',
        body: {
          decision,
          notes:
            customNotes ||
            (decision === 'rejected'
              ? 'Rejected after reviewing inspection observations.'
              : 'Approved after passing inspection.'),
        },
      });
      setNotice(
        decision === 'approved'
          ? `Approved & auto-generated signed PDF certificate ${res.certificate?.certNumber} with unique QR code.`
          : 'Application rejected and returned to merchant with notes.'
      );
      setReviewApp(null);
      setDecisionNotes('');
      await loadAll();
      if (decision === 'approved' && res.certificate) {
        setSelectedCert(res.certificate);
        if (autoDownloadPdf) {
          await downloadPdfBlob(res.certificate.certNumber).catch(() => {});
        }
      }
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRunExpirySweep = async () => {
    setError('');
    setNotice('');
    try {
      const res = await apiRequest('/api/admin/expiry-sweep', { method: 'POST' });
      const s = res.summary;
      setNotice(
        `Expiry sweep completed: ${s.markedExpiringSoon} marked EXPIRING_SOON, ${s.markedExpired} marked EXPIRED, ${s.remindersQueued} renewal reminders queued.`
      );
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRevoke = async (certNumber) => {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/certificates/${certNumber}/revoke`, {
        method: 'PATCH',
        body: { reason: 'Revoked during administrative audit' },
      });
      setNotice(`Certificate ${certNumber} revoked immediately.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const pendingApprovals = applications.filter((a) => a.status === 'inspected');
  const filteredApplications = applications.filter((a) =>
    statusFilter === 'ALL' ? true : a.status === statusFilter
  );

  const maxWorkload = Math.max(1, ...officers.map((o) => o.activeWorkload || 0));

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-7 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-950">
            Directorate Administration
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Jurisdiction analytics, officer workload balancing, inspection approvals, and expiry governance.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm">
            <input
              type="checkbox"
              checked={autoDownloadPdf}
              onChange={(e) => setAutoDownloadPdf(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
            />
            <span>Auto-download PDF on approval</span>
          </label>
          <button
            onClick={handleRunExpirySweep}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-slate-800"
          >
            <Play className="h-3.5 w-3.5 text-sky-400" />
            Run Daily Expiry Sweep
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
          {notice}
        </div>
      )}

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Registered Devices"
          value={overview?.totals?.instruments ?? '—'}
          subtitle="Across jurisdictions"
          icon={Scale}
          tone="sky"
        />
        <StatCard
          title="Valid Certificates"
          value={overview?.totals?.validCertificates ?? '—'}
          subtitle="Active & compliant"
          icon={CheckCircle2}
          tone="emerald"
        />
        <StatCard
          title="Expiring Soon (≤30d)"
          value={overview?.totals?.expiringSoon ?? '—'}
          subtitle="Renewal reminders active"
          icon={Clock}
          tone="amber"
        />
        <StatCard
          title="Overdue / Expired"
          value={overview?.totals?.overdueOrExpired ?? '—'}
          subtitle="Requires re-verification"
          icon={AlertCircle}
          tone="rose"
        />
      </div>

      {/* Pending Verification Approvals Banner */}
      {pendingApprovals.length > 0 && (
        <section className="overflow-hidden rounded-2xl border-2 border-indigo-200 bg-gradient-to-br from-indigo-50/80 via-white to-sky-50/70 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 bg-indigo-950 px-5 py-3.5 text-white">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-sky-400" />
              <h2 className="text-sm font-extrabold tracking-wide">
                Pending Application Verification ({pendingApprovals.length} Ready for Approval / Rejection)
              </h2>
            </div>
            <span className="text-[11px] text-indigo-200">
              Approving automatically generates a signed PDF certificate &amp; unique QR code
            </span>
          </div>
          <div className="divide-y divide-indigo-100">
            {pendingApprovals.map((app) => (
              <div key={app._id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-extrabold text-slate-950">
                      {app.appNumber}
                    </span>
                    <StatusBadge status={app.inspection?.result || 'inspected'} />
                    <span className="text-xs font-medium text-slate-500">
                      &bull; {app.jurisdiction}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-slate-900">
                    {app.instrumentId?.manufacturer} {app.instrumentId?.model} (
                    <span className="font-mono text-xs">{app.instrumentId?.serialNumber}</span>)
                  </p>
                  <p className="text-xs text-slate-600">
                    Zero: <strong>{app.inspection?.observations?.zeroError}</strong> | Measured:{' '}
                    <strong>{app.inspection?.observations?.measuredError}</strong> vs MPE:{' '}
                    <strong>{app.inspection?.observations?.mpeLimit}</strong> | Seal:{' '}
                    <strong className="font-mono">
                      {app.inspection?.observations?.sealNumber || '—'}
                    </strong>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => {
                      setReviewApp(app);
                      setDecisionNotes(app.inspection?.observations?.notes || '');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-bold text-indigo-700 shadow-sm transition hover:bg-indigo-50"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Review Evidence
                  </button>
                  {app.inspection?.result === 'PASS' && (
                    <button
                      onClick={() => handleDecision(app._id, 'approved')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Approve &amp; Generate PDF
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setReviewApp(app);
                      setDecisionNotes(app.inspection?.observations?.notes || '');
                    }}
                    className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-rose-700"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Officer Workload + Central Queue */}
      <div className="grid gap-6 lg:grid-cols-[350px_1fr]">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-extrabold text-slate-900">Officer &amp; Lab Workload</h2>
            <Users className="h-4 w-4 text-slate-400" />
          </div>
          <div className="divide-y divide-slate-100">
            {officers.map((off) => {
              const pct = Math.round(((off.activeWorkload || 0) / maxWorkload) * 100);
              return (
                <div key={off._id} className="space-y-2 p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-slate-900">{off.name}</p>
                      <p className="text-[11px] font-medium text-slate-500">
                        {off.role.toUpperCase()} &bull; {off.jurisdiction}
                      </p>
                    </div>
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-bold text-slate-800">
                      {off.activeWorkload}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-sky-500 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <h2 className="text-base font-extrabold text-slate-900">
              Central Application Queue
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {['ALL', 'submitted', 'assigned', 'inspected', 'approved', 'rejected'].map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold uppercase transition ${
                    statusFilter === st
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {loading ? (
              <div className="p-6 text-center text-sm text-slate-400">Loading queue...</div>
            ) : filteredApplications.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-400">
                No applications in &ldquo;{statusFilter}&rdquo; status.
              </div>
            ) : (
              filteredApplications.map((app) => (
                <div key={app._id} className="space-y-3 p-4 transition hover:bg-slate-50/50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900">
                          {app.appNumber}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          {app.jurisdiction}
                        </span>
                        <span className="text-[11px] capitalize text-slate-500">
                          {app.verificationType.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-bold text-slate-900">
                        {app.instrumentId?.manufacturer} {app.instrumentId?.model}{' '}
                        <span className="font-mono text-xs font-medium text-slate-500">
                          ({app.instrumentId?.serialNumber})
                        </span>
                      </p>
                    </div>
                    <StatusBadge status={app.status} />
                  </div>

                  {app.status === 'submitted' && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3">
                      <select
                        value={assigneeSelection[app._id] || ''}
                        onChange={(e) =>
                          setAssigneeSelection({ ...assigneeSelection, [app._id]: e.target.value })
                        }
                        className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
                      >
                        <option value="">Select jurisdiction LMO / Lab...</option>
                        {officers.map((off) => (
                          <option key={off._id} value={off._id}>
                            {off.name} ({off.jurisdiction} — {off.activeWorkload} active)
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() => handleAssign(app._id)}
                        className="rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-800"
                      >
                        Assign Officer / Lab
                      </button>
                    </div>
                  )}

                  {app.status === 'inspected' && app.inspection && (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-indigo-950">
                            Inspection Result:
                          </span>
                          <StatusBadge status={app.inspection.result} />
                          <span className="text-slate-600">
                            ({app.inspection.photos?.length || 0} photo proof)
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            onClick={() => {
                              setReviewApp(app);
                              setDecisionNotes(app.inspection.observations?.notes || '');
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Inspect Evidence
                          </button>
                          {app.inspection.result === 'PASS' && (
                            <button
                              onClick={() => handleDecision(app._id, 'approved')}
                              className="rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
                            >
                              Approve &amp; Issue Signed Certificate
                            </button>
                          )}
                          <button
                            onClick={() => handleDecision(app._id, 'rejected')}
                            className="rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-rose-700"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                      <p className="mt-2 text-slate-700">
                        Zero: <strong>{app.inspection.observations?.zeroError}</strong> | Measured:{' '}
                        <strong>{app.inspection.observations?.measuredError}</strong> | Limit:{' '}
                        <strong>{app.inspection.observations?.mpeLimit}</strong> | Seal:{' '}
                        <strong className="font-mono">
                          {app.inspection.observations?.sealNumber || '—'}
                        </strong>
                      </p>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Certificate Registry */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-extrabold text-slate-900">
            Certificate Registry &amp; Revocation
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Certificate No</th>
                <th className="px-5 py-3">Serial No</th>
                <th className="px-5 py-3">Merchant</th>
                <th className="px-5 py-3">Expiry</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {certificates.map((cert) => (
                <tr key={cert._id} className="transition hover:bg-slate-50/80">
                  <td className="px-5 py-3.5 font-mono text-xs font-bold text-slate-900">
                    {cert.certNumber}
                  </td>
                  <td className="px-5 py-3.5 font-mono text-xs text-slate-700">
                    {cert.instrumentId?.serialNumber}
                  </td>
                  <td className="px-5 py-3.5 text-xs font-medium text-slate-700">
                    {cert.ownerId?.organization || cert.ownerId?.name}
                  </td>
                  <td className="px-5 py-3.5 text-xs tabular-nums text-slate-600">
                    {new Date(cert.expiryDate).toISOString().slice(0, 10)}
                  </td>
                  <td className="px-5 py-3.5">
                    <StatusBadge status={cert.status} />
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex gap-2">
                      <button
                        onClick={() => setSelectedCert(cert)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
                      >
                        <QrCode className="h-3.5 w-3.5 text-sky-600" />
                        QR / PDF
                      </button>
                      {cert.status !== 'REVOKED' && (
                        <button
                          onClick={() => handleRevoke(cert.certNumber)}
                          className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 transition hover:bg-red-100"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Revoke
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <CertificateModal certificate={selectedCert} onClose={() => setSelectedCert(null)} />

      {/* Inspection Evidence Review Modal */}
      {reviewApp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-slate-950 px-6 py-4 text-white">
              <div>
                <h3 className="font-mono text-base font-bold">{reviewApp.appNumber} — Inspection Evidence</h3>
                <p className="text-xs text-slate-400">
                  {reviewApp.instrumentId?.manufacturer} {reviewApp.instrumentId?.model} (
                  {reviewApp.instrumentId?.serialNumber})
                </p>
              </div>
              <button
                onClick={() => setReviewApp(null)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-4 p-6">
              <div className="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-2">
                <div>Zero Error: <strong>{reviewApp.inspection?.observations?.zeroError}</strong></div>
                <div>Repeatability: <strong>{reviewApp.inspection?.observations?.repeatability}</strong></div>
                <div>Eccentric Loading: <strong>{reviewApp.inspection?.observations?.eccentricLoading}</strong></div>
                <div>Measured vs MPE: <strong>{reviewApp.inspection?.observations?.measuredError} / {reviewApp.inspection?.observations?.mpeLimit}</strong></div>
                <div>Seal No: <strong className="font-mono">{reviewApp.inspection?.observations?.sealNumber || '—'}</strong></div>
                <div>Verdict: <StatusBadge status={reviewApp.inspection?.result} /></div>
              </div>

              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                  Timestamped Photographs ({reviewApp.inspection?.photos?.length || 0})
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {(reviewApp.inspection?.photos || []).map((p, i) => (
                    <div key={i} className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
                      <img src={p.dataUrl} alt={p.filename} className="h-40 w-full rounded-lg object-cover" />
                      <p className="mt-1.5 text-[11px] text-slate-600">
                        {p.filename} &bull; {new Date(p.capturedAt).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Review / Rejection Notes
                </label>
                <input
                  value={decisionNotes}
                  onChange={(e) => setDecisionNotes(e.target.value)}
                  placeholder="Optional remarks for approval or rejection reason"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  onClick={() => handleDecision(reviewApp._id, 'rejected', decisionNotes)}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
                >
                  Reject Application
                </button>
                {reviewApp.inspection?.result === 'PASS' && (
                  <button
                    onClick={() => handleDecision(reviewApp._id, 'approved', decisionNotes)}
                    className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    Approve &amp; Issue Signed Certificate
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
