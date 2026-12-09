import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FlaskConical,
  MapPin,
  QrCode,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { apiRequest, downloadPdfBlob } from '../api/client.js';
import StatusBadge from './StatusBadge.jsx';
import CertificateModal from './CertificateModal.jsx';

function createTimestampedSamplePhoto(serialNumber) {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 280;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 480, 280);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.strokeRect(12, 12, 456, 256);
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('METRIVERIFY FIELD EVIDENCE', 28, 56);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '15px monospace';
  ctx.fillText(`Serial: ${serialNumber || 'DEVICE'}`, 28, 104);
  ctx.fillText(`UTC:    ${new Date().toISOString()}`, 28, 136);
  ctx.fillStyle = '#22c55e';
  ctx.fillText('SEAL & CALIBRATION CHECK VERIFIED', 28, 190);
  return canvas.toDataURL('image/png');
}

export default function InspectionWorkspace({ roleType = 'officer' }) {
  const [applications, setApplications] = useState([]);
  const [certificates, setCertificates] = useState([]);
  const [selectedApp, setSelectedApp] = useState(null);
  const [selectedCert, setSelectedCert] = useState(null);
  const [decisionNotes, setDecisionNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showMpeGuide, setShowMpeGuide] = useState(false);

  const [form, setForm] = useState({
    zeroError: '0 g',
    repeatability: '±10 g',
    eccentricLoading: '±15 g',
    mpeLimit: '±50 g',
    measuredError: '8 g',
    referenceMassesUsed:
      roleType === 'lab'
        ? 'NABL Class E2/F1 Reference Standard Masses'
        : 'Certified M1 Cast Iron Field Weights',
    sealNumber: '',
    notes: '',
    result: 'PASS',
    photos: [],
  });

  const loadAssigned = async () => {
    setLoading(true);
    try {
      const [appRes, certRes] = await Promise.all([
        apiRequest('/api/applications'),
        apiRequest('/api/certificates'),
      ]);
      setApplications(appRes.applications);
      setCertificates(certRes.certificates || []);
      const firstAssigned = appRes.applications.find((a) => a.status === 'assigned');
      setSelectedApp((prev) =>
        prev && appRes.applications.some((a) => a._id === prev._id)
          ? appRes.applications.find((a) => a._id === prev._id)
          : firstAssigned || appRes.applications[0] || null
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAssigned();
  }, []);

  const handlePhotoUpload = (e) => {
    const files = Array.from(e.target.files || []);
    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        setForm((prev) => ({
          ...prev,
          photos: [
            ...prev.photos,
            {
              filename: file.name,
              dataUrl: reader.result,
              caption: `Field capture (${new Date().toLocaleTimeString()})`,
              capturedAt: new Date().toISOString(),
            },
          ],
        }));
      };
      reader.readAsDataURL(file);
    });
  };

  const handleCaptureSample = () => {
    const dataUrl = createTimestampedSamplePhoto(selectedApp?.instrumentId?.serialNumber);
    setForm((prev) => ({
      ...prev,
      photos: [
        ...prev.photos,
        {
          filename: `evidence-${Date.now()}.png`,
          dataUrl,
          caption: 'Timestamped device & seal photo',
          capturedAt: new Date().toISOString(),
        },
      ],
    }));
  };

  const handleRemovePhoto = (index) => {
    setForm((prev) => ({
      ...prev,
      photos: prev.photos.filter((_, i) => i !== index),
    }));
  };

  const handleVerifyDecision = async (appId, decision, notes) => {
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const res = await apiRequest(`/api/applications/${appId}/decision`, {
        method: 'PATCH',
        body: {
          decision,
          notes:
            notes ||
            (decision === 'rejected'
              ? 'Rejected by Legal Metrology Officer after inspection.'
              : 'Verified and approved by Legal Metrology Officer.'),
        },
      });
      setDecisionNotes('');
      setNotice(
        decision === 'approved'
          ? `Approved & auto-generated PDF certificate ${res.certificate?.certNumber} with unique QR code.`
          : 'Application rejected and returned to merchant with inspection notes.'
      );
      await loadAssigned();
      if (decision === 'approved' && res.certificate) {
        setSelectedCert(res.certificate);
        await downloadPdfBlob(res.certificate.certNumber).catch(() => {});
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitInspection = async (e, { autoVerify = false } = {}) => {
    if (e) e.preventDefault();
    if (!selectedApp) return;
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      await apiRequest('/api/inspections', {
        method: 'POST',
        body: {
          applicationId: selectedApp._id,
          observations: {
            zeroError: form.zeroError,
            repeatability: form.repeatability,
            eccentricLoading: form.eccentricLoading,
            mpeLimit: form.mpeLimit,
            measuredError: form.measuredError,
            referenceMassesUsed: form.referenceMassesUsed,
            sealNumber: form.sealNumber,
            notes: form.notes,
          },
          result: form.result,
          photos: form.photos,
        },
      });

      if (autoVerify && roleType === 'officer') {
        const decision = form.result === 'PASS' ? 'approved' : 'rejected';
        await handleVerifyDecision(selectedApp._id, decision, form.notes);
        setForm((prev) => ({ ...prev, photos: [], notes: '', sealNumber: '' }));
        return;
      }

      setNotice(
        `Inspection recorded for ${selectedApp.appNumber}. ${
          roleType === 'officer'
            ? 'Ready for final verification approval/rejection.'
            : 'Forwarded to Directorate Admin for approval.'
        }`
      );
      setForm((prev) => ({ ...prev, photos: [], notes: '', sealNumber: '' }));
      await loadAssigned();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const assignedCount = applications.filter((a) => a.status === 'assigned').length;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-7 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                roleType === 'lab'
                  ? 'bg-indigo-100 text-indigo-700'
                  : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              {roleType === 'lab' ? (
                <FlaskConical className="h-5 w-5" />
              ) : (
                <ClipboardCheck className="h-5 w-5" />
              )}
            </div>
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
                {roleType === 'lab'
                  ? 'Accredited Laboratory Verification Portal'
                  : 'LMO Mobile Inspection Console'}
              </h1>
              <p className="text-xs text-slate-500 sm:text-sm">
                {roleType === 'lab'
                  ? 'Record NABL laboratory calibration errors, MPE compliance, and equipment photographs.'
                  : 'Phone-first inspection form with zero error, repeatability, eccentric loading & mandatory photo proof.'}
              </p>
            </div>
          </div>
        </div>
        <span className="rounded-full bg-sky-100 px-3.5 py-1.5 text-xs font-extrabold text-sky-800 ring-1 ring-sky-200">
          {assignedCount} Pending Visit{assignedCount === 1 ? '' : 's'}
        </span>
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

      <div className="grid gap-6 lg:grid-cols-[330px_1fr]">
        {/* Assigned Queue */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Assigned Queue ({applications.length})
          </h2>
          {loading ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-400">
              Loading assignments...
            </div>
          ) : applications.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              No applications currently assigned to your account.
            </div>
          ) : (
            applications.map((app) => (
              <button
                key={app._id}
                type="button"
                onClick={() => setSelectedApp(app)}
                className={`w-full rounded-2xl border p-4 text-left transition ${
                  selectedApp?._id === app._id
                    ? 'border-sky-500 bg-sky-50/70 shadow-sm ring-1 ring-sky-500'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-slate-900">
                    {app.appNumber}
                  </span>
                  <StatusBadge status={app.status} />
                </div>
                <p className="mt-2 text-sm font-bold text-slate-900">
                  {app.instrumentId?.manufacturer} {app.instrumentId?.model}
                </p>
                <p className="font-mono text-xs text-slate-500">
                  SN: {app.instrumentId?.serialNumber}
                </p>
                <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-600">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>{app.instrumentId?.location}</span>
                </p>
              </button>
            ))
          )}
        </div>

        {/* Inspection Form */}
        {selectedApp && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-mono text-base font-extrabold text-slate-950">
                    {selectedApp.appNumber}
                  </h2>
                  <span className="text-slate-300">&bull;</span>
                  <span className="font-mono text-sm font-semibold text-sky-700">
                    {selectedApp.instrumentId?.serialNumber}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Merchant: <strong>{selectedApp.applicantId?.name}</strong> (
                  {selectedApp.applicantId?.phone}) &bull; Capacity:{' '}
                  {selectedApp.instrumentId?.capacity}
                </p>
              </div>
              <StatusBadge status={selectedApp.status} />
            </div>

            {selectedApp.status !== 'assigned' ? (
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-5 text-sm text-slate-700">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                    Inspection recorded (Current status: {selectedApp.status})
                  </div>
                  {selectedApp.status === 'approved' && (() => {
                    const cert = certificates.find(
                      (c) => String(c.applicationId) === String(selectedApp._id)
                    );
                    return cert ? (
                      <button
                        type="button"
                        onClick={() => setSelectedCert(cert)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                      >
                        <QrCode className="h-3.5 w-3.5 text-sky-400" />
                        View Signed QR &amp; PDF
                      </button>
                    ) : null;
                  })()}
                </div>
                {selectedApp.inspection && (
                  <div className="grid gap-3 rounded-xl bg-white p-4 text-xs sm:grid-cols-2">
                    <div>
                      <span className="text-slate-400">Zero Error:</span>{' '}
                      <strong>{selectedApp.inspection.observations?.zeroError}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400">Repeatability:</span>{' '}
                      <strong>{selectedApp.inspection.observations?.repeatability}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400">Measured vs MPE:</span>{' '}
                      <strong>
                        {selectedApp.inspection.observations?.measuredError} /{' '}
                        {selectedApp.inspection.observations?.mpeLimit}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400">Submitted Result:</span>{' '}
                      <StatusBadge status={selectedApp.inspection.result} />
                    </div>
                  </div>
                )}

                {selectedApp.status === 'inspected' && roleType === 'officer' && (
                  <div className="space-y-3 rounded-xl border border-indigo-200 bg-white p-4">
                    <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-indigo-900">
                      <ShieldCheck className="h-4 w-4 text-sky-600" />
                      Inspector Verification System (Approve / Reject)
                    </div>
                    <input
                      value={decisionNotes}
                      onChange={(e) => setDecisionNotes(e.target.value)}
                      placeholder="Optional verification remarks or rejection reason..."
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                    <div className="flex flex-wrap gap-2">
                      {selectedApp.inspection?.result === 'PASS' && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            handleVerifyDecision(selectedApp._id, 'approved', decisionNotes)
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Approve &amp; Auto-Generate PDF Certificate
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          handleVerifyDecision(selectedApp._id, 'rejected', decisionNotes)
                        }
                        className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-rose-700 disabled:opacity-50"
                      >
                        Reject Application
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <form onSubmit={handleSubmitInspection} className="space-y-5">
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3">
                  <button
                    type="button"
                    onClick={() => setShowMpeGuide((v) => !v)}
                    className="flex w-full items-center justify-between text-xs font-bold text-sky-900"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <BookOpen className="h-3.5 w-3.5 text-sky-600" />
                      MPE Tolerance Reference (LM General Rules, 2011)
                    </span>
                    <span>{showMpeGuide ? 'Hide' : 'Show Guide'}</span>
                  </button>
                  {showMpeGuide && (
                    <div className="mt-2.5 grid gap-2 border-t border-sky-200 pt-2.5 text-[11px] text-sky-950 sm:grid-cols-2">
                      <div><strong>Class III Scales:</strong> ±0.5e (≤500e), ±1.0e (500–2000e), ±1.5e (&gt;2000e)</div>
                      <div><strong>Fuel Dispensers (Class 0.5):</strong> ±0.5% (±25 mL per 5 L measure)</div>
                      <div><strong>Weighbridges:</strong> ±0.5e to ±1.5e at 1/3 capacity corner test</div>
                      <div><strong>Zero &amp; Repeatability:</strong> Zero within ±0.5e; spread ≤ MPE</div>
                    </div>
                  )}
                </div>

                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Zero Error
                    </label>
                    <input
                      required
                      value={form.zeroError}
                      onChange={(e) => setForm({ ...form, zeroError: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Repeatability
                    </label>
                    <input
                      required
                      value={form.repeatability}
                      onChange={(e) => setForm({ ...form, repeatability: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Eccentric Loading
                    </label>
                    <input
                      value={form.eccentricLoading}
                      onChange={(e) => setForm({ ...form, eccentricLoading: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      MPE Limit (Class)
                    </label>
                    <input
                      required
                      value={form.mpeLimit}
                      onChange={(e) => setForm({ ...form, mpeLimit: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Measured Max Error
                    </label>
                    <input
                      required
                      value={form.measuredError}
                      onChange={(e) => setForm({ ...form, measuredError: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Tamper Seal Number
                    </label>
                    <input
                      value={form.sealNumber}
                      onChange={(e) => setForm({ ...form, sealNumber: e.target.value })}
                      placeholder="e.g., PB-LM-90211"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Calibrated Reference Masses / Standards Used
                  </label>
                  <input
                    value={form.referenceMassesUsed}
                    onChange={(e) => setForm({ ...form, referenceMassesUsed: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-sky-500 focus:outline-none"
                  />
                </div>

                {/* Mandatory Photo Evidence */}
                <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-extrabold text-slate-800">
                        Mandatory Timestamped Photographs *
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Capture the instrument, serial plate, and applied physical seal.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-sm ring-1 ring-slate-200 transition hover:bg-slate-100">
                        <Upload className="h-3.5 w-3.5" />
                        Upload / Camera
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          multiple
                          onChange={handlePhotoUpload}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={handleCaptureSample}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-sky-700"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        Capture Sample Photo
                      </button>
                    </div>
                  </div>

                  {form.photos.length > 0 && (
                    <div className="mt-3.5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {form.photos.map((p, idx) => (
                        <div
                          key={idx}
                          className="group relative overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm"
                        >
                          <img
                            src={p.dataUrl}
                            alt={p.filename}
                            className="h-24 w-full rounded-lg object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemovePhoto(idx)}
                            className="absolute right-2.5 top-2.5 rounded-lg bg-slate-900/75 p-1 text-white opacity-0 transition group-hover:opacity-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                          <p className="mt-1 truncate px-1 text-[10px] font-medium text-slate-500">
                            {new Date(p.capturedAt).toLocaleTimeString()}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Verdict Selector Cards */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, result: 'PASS' })}
                    className={`flex items-center gap-3 rounded-xl border-2 p-3.5 text-left transition ${
                      form.result === 'PASS'
                        ? 'border-emerald-500 bg-emerald-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <CheckCircle2
                      className={`h-5 w-5 ${
                        form.result === 'PASS' ? 'text-emerald-600' : 'text-slate-400'
                      }`}
                    />
                    <div>
                      <div className="text-xs font-extrabold text-slate-900">PASS</div>
                      <div className="text-[11px] text-slate-500">Readings within MPE limits</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, result: 'FAIL' })}
                    className={`flex items-center gap-3 rounded-xl border-2 p-3.5 text-left transition ${
                      form.result === 'FAIL'
                        ? 'border-rose-500 bg-rose-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <XCircle
                      className={`h-5 w-5 ${
                        form.result === 'FAIL' ? 'text-rose-600' : 'text-slate-400'
                      }`}
                    />
                    <div>
                      <div className="text-xs font-extrabold text-slate-900">FAIL</div>
                      <div className="text-[11px] text-slate-500">Exceeds MPE / Defective</div>
                    </div>
                  </button>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Inspector Notes
                  </label>
                  <input
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    placeholder="Field observations, calibration remarks, or rejection reason"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <button
                    type="submit"
                    disabled={submitting || form.photos.length === 0}
                    className="flex-1 rounded-xl border border-slate-300 bg-white py-3.5 text-xs font-bold text-slate-900 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {submitting
                      ? 'Submitting...'
                      : form.photos.length === 0
                      ? 'Attach at Least 1 Photograph to Submit'
                      : 'Submit Inspection Only'}
                  </button>
                  {roleType === 'officer' && (
                    <button
                      type="button"
                      disabled={submitting || form.photos.length === 0}
                      onClick={() => handleSubmitInspection(null, { autoVerify: true })}
                      className={`flex-1 rounded-xl py-3.5 text-xs font-bold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-40 ${
                        form.result === 'PASS'
                          ? 'bg-emerald-600 hover:bg-emerald-700'
                          : 'bg-rose-600 hover:bg-rose-700'
                      }`}
                    >
                      {form.result === 'PASS'
                        ? 'Submit, Approve & Generate PDF Certificate'
                        : 'Submit & Reject Application'}
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        )}
      </div>

      <CertificateModal certificate={selectedCert} onClose={() => setSelectedCert(null)} />
    </div>
  );
}
