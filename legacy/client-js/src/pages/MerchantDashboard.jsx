import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ClipboardList,
  Download,
  FileCheck2,
  Plus,
  QrCode,
  Scale,
  Search,
  X,
} from 'lucide-react';
import { apiRequest, downloadPdfBlob } from '../api/client.js';
import StatCard from '../components/StatCard.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import CertificateModal from '../components/CertificateModal.jsx';

const PIPELINE_STEPS = ['submitted', 'assigned', 'inspected', 'approved'];

function WorkflowStepper({ status }) {
  if (status === 'rejected') {
    return (
      <div className="mt-2 flex items-center gap-1.5 text-[11px] font-bold text-rose-700">
        <span className="h-2 w-2 rounded-full bg-rose-500" />
        Rejected after inspection — ready for re-submission
      </div>
    );
  }
  const activeIdx = PIPELINE_STEPS.indexOf(status);
  return (
    <div className="mt-2.5 flex items-center gap-1.5">
      {PIPELINE_STEPS.map((step, idx) => {
        const done = idx <= activeIdx;
        return (
          <React.Fragment key={step}>
            <div className="flex items-center gap-1">
              <span
                className={`h-2 w-2 rounded-full ${
                  done ? 'bg-emerald-500' : 'bg-slate-200'
                }`}
              />
              <span
                className={`text-[10px] font-semibold capitalize ${
                  done ? 'text-slate-800' : 'text-slate-400'
                }`}
              >
                {step}
              </span>
            </div>
            {idx < PIPELINE_STEPS.length - 1 && (
              <div className={`h-0.5 flex-1 rounded ${idx < activeIdx ? 'bg-emerald-400' : 'bg-slate-200'}`} />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}

export default function MerchantDashboard() {
  const [instruments, setInstruments] = useState([]);
  const [applications, setApplications] = useState([]);
  const [certificates, setCertificates] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [selectedCert, setSelectedCert] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  const [form, setForm] = useState({
    type: 'weighing_scale',
    manufacturer: '',
    model: '',
    serialNumber: '',
    capacity: '',
    accuracyClass: 'Class III',
    location: '',
    jurisdiction: 'Jalandhar-Central',
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [instRes, appRes, certRes, remRes] = await Promise.all([
        apiRequest('/api/instruments'),
        apiRequest('/api/applications'),
        apiRequest('/api/certificates'),
        apiRequest('/api/admin/reminders'),
      ]);
      setInstruments(instRes.instruments);
      setApplications(appRes.applications);
      setCertificates(certRes.certificates);
      setReminders(remRes.reminders);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRegisterInstrument = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/instruments', { method: 'POST', body: form });
      setNotice('Instrument registered successfully.');
      setShowAddForm(false);
      setForm({
        type: 'weighing_scale',
        manufacturer: '',
        model: '',
        serialNumber: '',
        capacity: '',
        accuracyClass: 'Class III',
        location: '',
        jurisdiction: 'Jalandhar-Central',
      });
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleApplyVerification = async (instrumentId, verificationType = 'periodic') => {
    setError('');
    setNotice('');
    try {
      const res = await apiRequest('/api/applications', {
        method: 'POST',
        body: { instrumentId, verificationType },
      });
      setNotice(`Application ${res.application.appNumber} submitted for verification.`);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const expiringCount = certificates.filter((c) =>
    ['EXPIRING_SOON', 'EXPIRED'].includes(c.status)
  ).length;

  const filteredInstruments = instruments.filter((inst) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      inst.serialNumber.toLowerCase().includes(q) ||
      inst.manufacturer.toLowerCase().includes(q) ||
      inst.model.toLowerCase().includes(q) ||
      inst.location.toLowerCase().includes(q)
    );
  });

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-7 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-950">
            Merchant Console
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Register trade instruments, track verification progress, and download tamper-evident QR certificates.
          </p>
        </div>
        <button
          onClick={() => setShowAddForm((v) => !v)}
          className="inline-flex items-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-slate-800"
        >
          {showAddForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {showAddForm ? 'Close Form' : 'Register New Instrument'}
        </button>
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

      {/* Renewal Reminders Banner */}
      {reminders.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50/60 p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-amber-800">
            <Bell className="h-4 w-4" />
            Automated Renewal Notices ({reminders.length})
          </div>
          <ul className="mt-2 space-y-1.5 text-xs text-amber-950">
            {reminders.slice(0, 4).map((r) => (
              <li key={r._id} className="flex items-center gap-2">
                <span className="rounded bg-amber-200/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                  {r.milestoneDays}d
                </span>
                <span>{r.message}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Instruments"
          value={instruments.length}
          subtitle="Registered devices"
          icon={Scale}
          tone="sky"
        />
        <StatCard
          title="Applications"
          value={applications.length}
          subtitle="Submitted & in-progress"
          icon={ClipboardList}
          tone="slate"
        />
        <StatCard
          title="Active Certificates"
          value={certificates.filter((c) => c.status === 'VALID').length}
          subtitle="Verified & compliant"
          icon={CheckCircle2}
          tone="emerald"
        />
        <StatCard
          title="Renewal Alerts"
          value={expiringCount}
          subtitle="Expiring soon or expired"
          icon={AlertTriangle}
          tone="amber"
        />
      </div>

      {/* Add Instrument Form */}
      {showAddForm && (
        <form
          onSubmit={handleRegisterInstrument}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-md"
        >
          <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base font-extrabold text-slate-900">Register New Instrument</h2>
            <span className="text-xs text-slate-400">Serial number must be globally unique</span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Type</label>
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              >
                <option value="weighing_scale">Weighing Scale</option>
                <option value="fuel_dispenser">Fuel Dispenser</option>
                <option value="weighbridge">Weighbridge</option>
                <option value="bench_balance">Bench Balance</option>
                <option value="flow_meter">Flow Meter</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Manufacturer</label>
              <input
                required
                value={form.manufacturer}
                onChange={(e) => setForm({ ...form, manufacturer: e.target.value })}
                placeholder="e.g., Avery India"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Model</label>
              <input
                required
                value={form.model}
                onChange={(e) => setForm({ ...form, model: e.target.value })}
                placeholder="e.g., HL-3000"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Serial Number (Unique)
              </label>
              <input
                required
                value={form.serialNumber}
                onChange={(e) => setForm({ ...form, serialNumber: e.target.value })}
                placeholder="e.g., AVR-JAL-2026-099"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Capacity</label>
              <input
                required
                value={form.capacity}
                onChange={(e) => setForm({ ...form, capacity: e.target.value })}
                placeholder="e.g., 300 kg"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Accuracy Class</label>
              <input
                value={form.accuracyClass}
                onChange={(e) => setForm({ ...form, accuracyClass: e.target.value })}
                placeholder="Class III"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Location</label>
              <input
                required
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="Shop / Pump address"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Jurisdiction</label>
              <select
                value={form.jurisdiction}
                onChange={(e) => setForm({ ...form, jurisdiction: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              >
                <option value="Jalandhar-Central">Jalandhar-Central</option>
                <option value="Jalandhar-South">Jalandhar-South</option>
                <option value="Ludhiana-East">Ludhiana-East</option>
              </select>
            </div>
          </div>
          <div className="mt-5 flex justify-end">
            <button
              type="submit"
              className="rounded-xl bg-blue-700 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-blue-800"
            >
              Save Instrument
            </button>
          </div>
        </form>
      )}

      {/* Instruments Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-extrabold text-slate-900">My Registered Instruments</h2>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search serial, model, location..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Serial Number</th>
                <th className="px-5 py-3">Device</th>
                <th className="px-5 py-3">Capacity</th>
                <th className="px-5 py-3">Location</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                    Loading instruments...
                  </td>
                </tr>
              ) : filteredInstruments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                    No matching instruments found.
                  </td>
                </tr>
              ) : (
                filteredInstruments.map((inst) => (
                  <tr key={inst._id} className="transition hover:bg-slate-50/80">
                    <td className="px-5 py-3.5 font-mono text-xs font-bold text-slate-900">
                      {inst.serialNumber}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-slate-900">
                        {inst.manufacturer} {inst.model}
                      </div>
                      <div className="text-xs capitalize text-slate-500">
                        {inst.type.replace(/_/g, ' ')} &bull; {inst.accuracyClass}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-xs font-medium text-slate-700">
                      {inst.capacity}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{inst.location}</td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={inst.status} />
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {['registered', 'expiring_soon', 'expired', 'rejected'].includes(
                        inst.status
                      ) && (
                        <button
                          onClick={() =>
                            handleApplyVerification(
                              inst._id,
                              inst.status === 'registered' ? 'initial' : 'reverification'
                            )
                          }
                          className="rounded-xl bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700 ring-1 ring-sky-200 transition hover:bg-sky-100"
                        >
                          {inst.status === 'registered' ? 'Request Verification' : 'Apply Renewal'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Applications & Certificates Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-base font-extrabold text-slate-900">Application Workflow Tracker</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {applications.map((app) => (
              <div key={app._id} className="p-4 transition hover:bg-slate-50/50">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-slate-900">
                    {app.appNumber}
                  </span>
                  <StatusBadge status={app.status} />
                </div>
                <p className="mt-1 text-xs font-medium text-slate-700">
                  {app.instrumentId?.manufacturer} {app.instrumentId?.model} (
                  <span className="font-mono text-slate-900">
                    {app.instrumentId?.serialNumber}
                  </span>
                  ) &bull; <span className="capitalize">{app.verificationType.replace(/_/g, ' ')}</span>
                </p>
                {app.assignedOfficer && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Assigned to: <span className="font-semibold">{app.assignedOfficer.name}</span>
                  </p>
                )}
                <WorkflowStepper status={app.status} />
                {app.status === 'rejected' && app.rejectionNotes && (
                  <p className="mt-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    <strong>Rejection Notes:</strong> {app.rejectionNotes}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h2 className="text-base font-extrabold text-slate-900">Issued Certificates</h2>
            <FileCheck2 className="h-4 w-4 text-slate-400" />
          </div>
          <div className="divide-y divide-slate-100">
            {certificates.map((cert) => (
              <div
                key={cert._id}
                className="flex items-center justify-between gap-3 p-4 transition hover:bg-slate-50/50"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900">
                      {cert.certNumber}
                    </span>
                    <StatusBadge status={cert.status} />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    SN: <span className="font-mono">{cert.instrumentId?.serialNumber}</span> &bull;
                    Expires{' '}
                    <span className="font-semibold tabular-nums text-slate-700">
                      {new Date(cert.expiryDate).toISOString().slice(0, 10)}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setSelectedCert(cert)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 transition hover:border-sky-300 hover:bg-sky-50"
                  >
                    <QrCode className="h-3.5 w-3.5 text-sky-600" />
                    QR
                  </button>
                  <button
                    onClick={() => downloadPdfBlob(cert.certNumber).catch((e) => setError(e.message))}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white transition hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <CertificateModal certificate={selectedCert} onClose={() => setSelectedCert(null)} />
    </div>
  );
}
