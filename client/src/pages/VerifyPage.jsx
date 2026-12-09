import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Cpu,
  KeyRound,
  MapPin,
  QrCode,
  Search,
  ShieldAlert,
  ShieldCheck,
  Store,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../api/client.js';
import StatusBadge from '../components/StatusBadge.jsx';

export default function VerifyPage() {
  const { certNumber: paramCert } = useParams();
  const [searchParams] = useSearchParams();
  const sigParam = searchParams.get('sig') || '';
  const kidParam = searchParams.get('kid') || '';

  const [certInput, setCertInput] = useState(paramCert || '');
  const [sigInput, setSigInput] = useState(sigParam);
  const [kidInput, setKidInput] = useState(kidParam);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const runVerification = async (cert, sig, kid) => {
    if (!cert) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (sig) params.set('sig', sig);
      if (kid) params.set('kid', kid);
      const res = await apiRequest(
        `/api/verify/${encodeURIComponent(cert.trim())}?${params.toString()}`,
        { auth: false }
      );
      setResult(res);
    } catch (err) {
      setError(err.message);
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (paramCert) {
      setCertInput(paramCert);
      setSigInput(sigParam);
      setKidInput(kidParam);
      runVerification(paramCert, sigParam, kidParam);
    }
  }, [paramCert, sigParam, kidParam]);

  const handleSubmit = (e) => {
    e.preventDefault();
    runVerification(certInput, sigInput, kidInput);
  };

  const handlePasteQrUrl = (raw) => {
    try {
      const parsed = new URL(raw.startsWith('http') ? raw : `http://localhost${raw}`);
      const parts = parsed.pathname.split('/').filter(Boolean);
      const cert = parts[parts.length - 1] || '';
      const sig = parsed.searchParams.get('sig') || '';
      const kid = parsed.searchParams.get('kid') || '';
      setCertInput(cert);
      setSigInput(sig);
      setKidInput(kid);
      runVerification(cert, sig, kid);
    } catch {
      setCertInput(raw);
    }
  };

  const bannerTheme = () => {
    if (!result) return '';
    if (!result.authentic || result.verdict === 'INVALID' || result.verdict === 'REVOKED') {
      return {
        wrapper: 'border-red-300 bg-gradient-to-br from-red-50 to-rose-50',
        header: 'bg-red-600 text-white',
      };
    }
    if (result.verdict === 'EXPIRED') {
      return {
        wrapper: 'border-rose-300 bg-gradient-to-br from-rose-50 to-orange-50',
        header: 'bg-rose-600 text-white',
      };
    }
    if (result.verdict === 'EXPIRING_SOON') {
      return {
        wrapper: 'border-amber-300 bg-gradient-to-br from-amber-50 to-yellow-50',
        header: 'bg-amber-600 text-white',
      };
    }
    return {
      wrapper: 'border-emerald-300 bg-gradient-to-br from-emerald-50 to-teal-50/60',
      header: 'bg-emerald-600 text-white',
    };
  };

  const theme = bannerTheme();

  return (
    <div className="bg-grid-slate min-h-[calc(100vh-4.25rem)] py-8 sm:py-10">
      <div className="mx-auto max-w-3xl space-y-6 px-4 sm:px-6">
        {/* Header */}
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-slate-900 to-blue-900 text-sky-400 shadow-lg ring-1 ring-slate-700">
            <QrCode className="h-7 w-7" />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-sky-700 ring-1 ring-sky-200">
            <ShieldCheck className="h-3.5 w-3.5" /> Public Registry Endpoint
          </span>
          <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
            Live Certificate Authenticity Check
          </h1>
          <p className="mx-auto mt-1.5 max-w-xl text-sm text-slate-600">
            Verifies the HMAC-SHA256 tag in constant time and checks real-time validity, expiry,
            and revocation status directly from the Legal Metrology database.
          </p>
        </div>

        {/* Lookup / QR Paste Card */}
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-md shadow-slate-200/50 sm:p-6"
        >
          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
              Quick Paste QR Verification URL
            </label>
            <input
              type="text"
              placeholder="Paste full /verify/MV-CERT-...?sig=...&kid=... link from a certificate"
              onChange={(e) => {
                if (e.target.value.includes('/verify/')) {
                  handlePasteQrUrl(e.target.value);
                }
              }}
              className="w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3.5 py-2.5 text-xs font-mono focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Certificate Number
              </label>
              <input
                required
                value={certInput}
                onChange={(e) => setCertInput(e.target.value)}
                placeholder="MV-CERT-2026-100001"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                HMAC-SHA256 Tag (sig)
              </label>
              <input
                required
                value={sigInput}
                onChange={(e) => setSigInput(e.target.value)}
                placeholder="base64url signature"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Key ID (kid)
              </label>
              <input
                value={kidInput}
                onChange={(e) => setKidInput(e.target.value)}
                placeholder="k1 / k2"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                const tampered = sigInput ? `${sigInput.slice(0, -4)}XXXX` : 'TAMPERED_SIG';
                setSigInput(tampered);
                runVerification(certInput, tampered, kidInput);
              }}
              disabled={!certInput}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-40"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Simulate Tampered Signature
            </button>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-950 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-50"
            >
              <Search className="h-3.5 w-3.5" />
              {loading ? 'Verifying Signature...' : 'Verify Live Status'}
            </button>
          </div>
        </form>

        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-700">
            {error}
          </div>
        )}

        {/* Verification Verdict Card */}
        {result && (
          <div className={`overflow-hidden rounded-3xl border-2 shadow-lg ${theme.wrapper}`}>
            <div className={`flex flex-wrap items-center justify-between gap-3 px-6 py-4 ${theme.header}`}>
              <div className="flex items-center gap-3">
                {result.authentic && result.verdict === 'VALID' && (
                  <CheckCircle2 className="h-7 w-7 shrink-0" />
                )}
                {result.authentic && result.verdict === 'EXPIRING_SOON' && (
                  <AlertTriangle className="h-7 w-7 shrink-0" />
                )}
                {(!result.authentic ||
                  ['EXPIRED', 'REVOKED', 'INVALID'].includes(result.verdict)) && (
                  <XCircle className="h-7 w-7 shrink-0" />
                )}
                <div>
                  <h2 className="text-base font-extrabold tracking-tight sm:text-lg">
                    {result.authentic
                      ? `Cryptographic Signature Valid — ${result.verdict.replace(/_/g, ' ')}`
                      : 'VERIFICATION FAILED — INVALID / TAMPERED'}
                  </h2>
                  <p className="text-xs opacity-90">
                    {result.authentic
                      ? 'HMAC-SHA256 tag matched in constant time against live registry.'
                      : result.reason}
                  </p>
                </div>
              </div>
              <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-extrabold uppercase tracking-wider backdrop-blur">
                {result.verdict}
              </span>
            </div>

            {result.authentic && (
              <div className="space-y-4 p-6">
                <div className="grid gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 text-sm shadow-sm sm:grid-cols-2">
                  <div className="flex items-start gap-2.5">
                    <QrCode className="mt-0.5 h-4 w-4 text-slate-400" />
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Certificate Number
                      </span>
                      <p className="font-mono text-sm font-bold text-slate-900">
                        {result.certificate.certNumber}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <Calendar className="mt-0.5 h-4 w-4 text-slate-400" />
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Validity Window
                      </span>
                      <p className="text-sm font-semibold tabular-nums text-slate-900">
                        {new Date(result.certificate.issueDate).toISOString().slice(0, 10)} &rarr;{' '}
                        {new Date(result.certificate.expiryDate).toISOString().slice(0, 10)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <Store className="mt-0.5 h-4 w-4 text-slate-400" />
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Merchant / Establishment
                      </span>
                      <p className="text-sm font-semibold text-slate-900">
                        {result.merchant?.organization || result.merchant?.name}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <KeyRound className="mt-0.5 h-4 w-4 text-slate-400" />
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Signing Key &amp; Live Status
                      </span>
                      <div className="mt-0.5 flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-700">
                          {result.certificate.keyId}
                        </span>
                        <StatusBadge status={result.certificate.status} />
                      </div>
                    </div>
                  </div>
                </div>

                {result.certificate.revokedReason && (
                  <div className="rounded-xl border border-red-200 bg-white p-3.5 text-xs font-medium text-red-700">
                    <strong>Revocation Notice:</strong> {result.certificate.revokedReason}
                  </div>
                )}

                {/* Physical Device Comparison Guide */}
                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                  <div className="mb-1.5 flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-800">
                    <ShieldCheck className="h-4 w-4 text-sky-600" />
                    Physical Device Comparison Checklist
                  </div>
                  <p className="mb-4 text-xs text-slate-500">
                    To prevent cloned QR stickers, confirm these live registry details match the
                    physical instrument at the counter:
                  </p>
                  <div className="grid gap-3 text-xs sm:grid-cols-2">
                    <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                      <span className="text-[11px] font-semibold text-slate-500">
                        Physical Serial Number
                      </span>
                      <p className="mt-0.5 font-mono text-sm font-extrabold text-slate-950">
                        {result.instrument.serialNumber}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                      <span className="flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                        <Cpu className="h-3.5 w-3.5" /> Make, Model &amp; Capacity
                      </span>
                      <p className="mt-0.5 text-sm font-bold text-slate-900">
                        {result.instrument.manufacturer} {result.instrument.model} &bull;{' '}
                        {result.instrument.capacity}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 sm:col-span-2">
                      <span className="flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                        <MapPin className="h-3.5 w-3.5" /> Registered Installation Address
                      </span>
                      <p className="mt-0.5 text-sm font-bold text-slate-900">
                        {result.instrument.location} ({result.instrument.jurisdiction})
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
