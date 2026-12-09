/**
 * Certificate rules shared by issuance, listing and public verification.
 * Calendar dates are evaluated in India Standard Time, matching the
 * database (mv_issue_certificate, mv_run_expiry_sweep).
 */
export const APP_TIME_ZONE = 'Asia/Kolkata';
export const EXPIRING_SOON_DAYS = 30;

export const CERTIFICATE_STATUSES = ['VALID', 'EXPIRING_SOON', 'EXPIRED', 'REVOKED', 'SUPERSEDED'] as const;
export type CertificateStatus = (typeof CERTIFICATE_STATUSES)[number];

export const CERTIFICATE_NUMBER = /^MV-\d{4}-\d{6,}$/;

/** Today's calendar date (YYYY-MM-DD) in the application time zone. */
export function todayInAppZone(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

const toUtc = (d: string) => new Date(`${d}T00:00:00Z`);
const fmt = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Expiry for a validity of N months: the day before the same calendar date
 * N months later (12 months from 2026-12-09 -> 2027-12-08). When that date
 * does not exist (issued on the 31st, or 29 February) the certificate runs to
 * the last day of the target month instead.
 */
export function expiryFor(issueDate: string, months: number): string {
  const d = toUtc(issueDate);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const day = d.getUTCDate();
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  if (day > lastDay) return fmt(new Date(Date.UTC(y, m, lastDay)));
  return fmt(new Date(Date.UTC(y, m, day - 1)));
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / 86_400_000);
}

/**
 * Status as of `today`. The stored status is refreshed by the daily sweep;
 * this makes verification correct even between sweeps.
 */
export function effectiveStatus(stored: CertificateStatus, expiryDate: string, today: string): CertificateStatus {
  if (stored === 'REVOKED' || stored === 'SUPERSEDED') return stored;
  const left = daysBetween(today, expiryDate);
  if (left < 0) return 'EXPIRED';
  if (left <= EXPIRING_SOON_DAYS) return 'EXPIRING_SOON';
  return 'VALID';
}

/** VALID and EXPIRING_SOON both mean the instrument may lawfully be used today. */
export const isInForce = (s: CertificateStatus) => s === 'VALID' || s === 'EXPIRING_SOON';

export function verifyUrl(base: string, certificateNumber: string, signature: string): string {
  return `${base}/verify/${encodeURIComponent(certificateNumber)}?s=${encodeURIComponent(signature)}`;
}

export const certificatePdfPath = (id: string, certificateNumber: string) => `${id}/${certificateNumber}.pdf`;

/** Serial numbers are compared ignoring case, spaces and dashes as people type them differently. */
export const normalizeSerial = (s: string) => s.toUpperCase().replace(/[\s-]+/g, '');

export type CertificateAction = 'downloadPdf' | 'revoke';

export function certificateActions(
  cert: { status: CertificateStatus; ownerId: string },
  viewer: { userId: string; role: string }
): CertificateAction[] {
  const actions: CertificateAction[] = ['downloadPdf'];
  if (viewer.role === 'admin' && cert.status !== 'REVOKED' && cert.status !== 'SUPERSEDED') actions.push('revoke');
  return actions;
}
