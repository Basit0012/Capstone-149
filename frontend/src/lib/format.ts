import type {
  ApplicationStatus,
  CertificateStatus,
  InstrumentStatus,
  InstrumentType,
  UserRole,
  VerificationType,
  VerifyResult,
} from './types';

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const dateTimeFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

/** Formats YYYY-MM-DD (a calendar date) or an ISO timestamp for display. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00+05:30`) : new Date(value);
  return Number.isNaN(d.getTime()) ? value : dateFmt.format(d);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : `${dateTimeFmt.format(d)} IST`;
}

/** Today's date in India Standard Time, as YYYY-MM-DD. */
export function todayIst(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const INSTRUMENT_TYPE_LABEL: Record<InstrumentType, string> = {
  weighing_scale: 'Weighing scale',
  fuel_dispenser: 'Fuel dispenser',
  weighbridge: 'Weighbridge',
  bench_balance: 'Bench balance',
  flow_meter: 'Flow meter',
  other: 'Other',
};

export function instrumentTypeLabel(t: string): string {
  return INSTRUMENT_TYPE_LABEL[t as InstrumentType] ?? t;
}

export const INSTRUMENT_STATUS_LABEL: Record<InstrumentStatus, string> = {
  registered: 'Registered',
  pending_verification: 'Pending verification',
  verified: 'Verified',
  expiring_soon: 'Expiring soon',
  expired: 'Expired',
  rejected: 'Rejected',
  revoked: 'Revoked',
};

export const APPLICATION_STATUS_LABEL: Record<ApplicationStatus, string> = {
  SUBMITTED: 'Submitted',
  ASSIGNED: 'Assigned',
  INSPECTED: 'Inspected',
  REJECTED: 'Rejected',
  APPROVED: 'Approved',
  CERTIFICATE_ISSUED: 'Certificate issued',
};

export const CERTIFICATE_STATUS_LABEL: Record<CertificateStatus, string> = {
  VALID: 'Valid',
  EXPIRING_SOON: 'Expiring soon',
  EXPIRED: 'Expired',
  REVOKED: 'Revoked',
  SUPERSEDED: 'Superseded',
};

export const VERIFY_RESULT_LABEL: Record<VerifyResult, string> = {
  ...CERTIFICATE_STATUS_LABEL,
  NOT_FOUND: 'Not found',
  INVALID: 'Could not be verified',
};

export const VERIFICATION_TYPE_LABEL: Record<VerificationType, string> = {
  initial: 'Initial verification',
  periodic: 'Periodic verification',
  reverification: 'Reverification',
  repair: 'After repair',
};

export const ROLE_LABEL: Record<UserRole, string> = {
  merchant: 'Merchant',
  officer: 'Legal Metrology Officer',
  lab: 'Laboratory',
  admin: 'Directorate admin',
};

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'muted';

export function statusTone(status: string): Tone {
  switch (status) {
    case 'VALID':
    case 'verified':
    case 'APPROVED':
    case 'CERTIFICATE_ISSUED':
    case 'PASS':
    case 'REPORTED':
      return 'success';
    case 'EXPIRING_SOON':
    case 'expiring_soon':
    case 'INSPECTED':
    case 'DRAFT':
      return 'warning';
    case 'EXPIRED':
    case 'expired':
    case 'REVOKED':
    case 'revoked':
    case 'REJECTED':
    case 'rejected':
    case 'FAIL':
    case 'INVALID':
    case 'NOT_FOUND':
    case 'suspended':
      return 'danger';
    case 'SUPERSEDED':
      return 'muted';
    case 'SUBMITTED':
    case 'ASSIGNED':
    case 'pending_verification':
      return 'info';
    default:
      return 'neutral';
  }
}

export function statusLabel(status: string): string {
  return (
    (APPLICATION_STATUS_LABEL as Record<string, string>)[status] ??
    (VERIFY_RESULT_LABEL as Record<string, string>)[status] ??
    (INSTRUMENT_STATUS_LABEL as Record<string, string>)[status] ??
    status.charAt(0).toUpperCase() + status.slice(1).toLowerCase().replace(/_/g, ' ')
  );
}

export function instrumentLabel(i: { manufacturer: string; model: string; serialNumber: string } | null | undefined): string {
  return i ? `${i.manufacturer} ${i.model} · ${i.serialNumber}` : '—';
}
