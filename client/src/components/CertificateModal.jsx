import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, CheckCircle2, Copy, Download, ExternalLink, ShieldAlert, X } from 'lucide-react';
import { downloadPdfBlob } from '../api/client.js';
import StatusBadge from './StatusBadge.jsx';

export default function CertificateModal({ certificate, onClose }) {
  const [downloading, setDownloading] = useState(false);
  const [buildTimeMs, setBuildTimeMs] = useState(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  if (!certificate) return null;

  const verifyPath = (() => {
    try {
      const url = new URL(certificate.qrPayload);
      return `${url.pathname}${url.search}`;
    } catch {
      return certificate.qrPayload;
    }
  })();

  const tamperedPath = (() => {
    try {
      const url = new URL(certificate.qrPayload);
      url.searchParams.set('sig', 'TAMPERED_SIGNATURE_TAG_0000');
      return `${url.pathname}${url.search}`;
    } catch {
      return `${verifyPath}&sig=TAMPERED`;
    }
  })();

  const handleDownload = async () => {
    setDownloading(true);
    setError('');
    try {
      const res = await downloadPdfBlob(certificate.certNumber);
      setBuildTimeMs(res.buildTimeMs);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between bg-slate-950 px-6 py-4 text-white">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-mono text-base font-bold">{certificate.certNumber}</h3>
              <span className="rounded bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-sky-300">
                Key {certificate.keyId}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              HMAC-SHA256 Protected Verification Certificate
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid gap-6 p-6 sm:grid-cols-[190px_1fr]">
          <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="rounded-xl bg-white p-2.5 shadow-sm ring-1 ring-slate-200">
              <QRCodeSVG value={certificate.qrPayload} size={140} level="H" includeMargin={false} />
            </div>
            <span className="mt-2.5 text-center text-[11px] font-semibold text-slate-500">
              EC Level H (~30% resilient)
            </span>
          </div>

          <div className="flex flex-col justify-center space-y-3 text-sm">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-medium text-slate-500">Registry Status</span>
              <StatusBadge status={certificate.status} />
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-medium text-slate-500">Serial Number</span>
              <span className="font-mono text-xs font-bold text-slate-900">
                {certificate.instrumentId?.serialNumber}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-medium text-slate-500">Instrument</span>
              <span className="text-xs font-semibold text-slate-800">
                {certificate.instrumentId?.manufacturer} {certificate.instrumentId?.model}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-medium text-slate-500">Issue Date</span>
              <span className="text-xs font-semibold tabular-nums text-slate-800">
                {new Date(certificate.issueDate).toISOString().slice(0, 10)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Expiry Date</span>
              <span className="text-xs font-bold tabular-nums text-slate-900">
                {new Date(certificate.expiryDate).toISOString().slice(0, 10)}
              </span>
            </div>
          </div>
        </div>

        {error && (
          <div className="mx-6 mb-4 rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
          <div className="flex flex-wrap gap-2">
            <a
              href={verifyPath}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open Public Verify
            </a>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(certificate.qrPayload);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Link Copied' : 'Copy QR Link'}
            </button>
            <a
              href={tamperedPath}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Test Tamper Check
            </a>
          </div>

          <button
            onClick={handleDownload}
            disabled={downloading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {downloading ? 'Building PDF...' : 'Download Signed PDF'}
          </button>
        </div>

        {buildTimeMs && (
          <div className="flex items-center justify-end gap-1.5 bg-emerald-50 px-6 py-2 text-[11px] font-semibold text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>PDF + QR EC-H generated in {buildTimeMs} ms (Target &lt; 500 ms)</span>
          </div>
        )}
      </div>
    </div>
  );
}
