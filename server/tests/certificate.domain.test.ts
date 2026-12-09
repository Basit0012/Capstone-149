import { describe, expect, it } from 'vitest';
import {
  certificateActions,
  effectiveStatus,
  expiryFor,
  normalizeSerial,
  todayInAppZone,
  verifyUrl,
} from '../src/domain/certificate.js';
import { pdfSafe, qrMatrix, renderCertificatePdf } from '../src/services/certificate-pdf.js';

describe('certificate dates', () => {
  it('ends the day before the anniversary', () => {
    expect(expiryFor('2026-12-09', 12)).toBe('2027-12-08');
    expect(expiryFor('2026-01-01', 12)).toBe('2026-12-31');
    expect(expiryFor('2026-03-15', 24)).toBe('2028-03-14');
  });

  it('runs to month end when the anniversary day does not exist', () => {
    expect(expiryFor('2024-02-29', 12)).toBe('2025-02-28');
    expect(expiryFor('2026-01-31', 1)).toBe('2026-02-28');
    expect(expiryFor('2027-01-31', 13)).toBe('2028-02-29');
  });

  it('uses India Standard Time for "today"', () => {
    expect(todayInAppZone(new Date('2026-12-09T18:29:00Z'))).toBe('2026-12-09');
    expect(todayInAppZone(new Date('2026-12-09T18:31:00Z'))).toBe('2026-12-10');
  });
});

describe('effective status', () => {
  const today = '2026-12-09';
  it('derives expiry state from dates between sweeps', () => {
    expect(effectiveStatus('VALID', '2027-12-08', today)).toBe('VALID');
    expect(effectiveStatus('VALID', '2027-01-08', today)).toBe('EXPIRING_SOON');
    expect(effectiveStatus('VALID', '2026-12-09', today)).toBe('EXPIRING_SOON');
    expect(effectiveStatus('EXPIRING_SOON', '2026-12-08', today)).toBe('EXPIRED');
  });
  it('never revives revoked or superseded certificates', () => {
    expect(effectiveStatus('REVOKED', '2027-12-08', today)).toBe('REVOKED');
    expect(effectiveStatus('SUPERSEDED', '2027-12-08', today)).toBe('SUPERSEDED');
  });
});

describe('helpers', () => {
  it('builds an encoded verification URL', () => {
    expect(verifyUrl('https://verify.example.in', 'MV-2026-000001', 'ab_-Z9')).toBe(
      'https://verify.example.in/verify/MV-2026-000001?s=ab_-Z9'
    );
  });
  it('compares serials the way people type them', () => {
    expect(normalizeSerial(' et-2026 00417 ')).toBe(normalizeSerial('ET-2026-00417'));
  });
  it('offers revocation to admins only, for live certificates', () => {
    const c = { status: 'VALID' as const, ownerId: 'm' };
    expect(certificateActions(c, { userId: 'a', role: 'admin' })).toEqual(['downloadPdf', 'revoke']);
    expect(certificateActions(c, { userId: 'm', role: 'merchant' })).toEqual(['downloadPdf']);
    expect(certificateActions({ ...c, status: 'REVOKED' }, { userId: 'a', role: 'admin' })).toEqual(['downloadPdf']);
  });
});

describe('certificate PDF', () => {
  const data = {
    certificateNumber: 'MV-2026-000042',
    issueDate: '2026-12-09',
    expiryDate: '2027-12-08',
    instrumentType: 'weighing_scale',
    manufacturer: 'Essae Teraoka',
    model: 'DS-852',
    serialNumber: 'ET-2026-00417',
    capacity: '30 kg',
    accuracyClass: 'Class III',
    location: 'Shop 14, ₹ market 🙂 ਜਲੰਧਰ',
    inspectionDate: '2026-12-08',
    ownerName: 'Harpreet Singh',
    businessName: 'Singh General Store',
    jurisdiction: 'Jalandhar Central',
    issuedBy: 'Demo Senior Officer',
    keyId: 'k1',
    signature: 'A'.repeat(43),
    verifyUrl: `http://localhost:5173/verify/MV-2026-000042?s=${'A'.repeat(43)}`,
  };

  it('renders a deterministic PDF even with characters the font lacks', async () => {
    const a = await renderCertificatePdf(data);
    const b = await renderCertificatePdf(data);
    expect(Buffer.from(a.slice(0, 5)).toString()).toBe('%PDF-');
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it('replaces unsupported characters', () => {
    expect(pdfSafe('₹ 500 ± 5 g 🙂\n')).toBe('Rs. 500 ± 5 g ? ');
  });

  it('encodes the verification URL in a QR matrix', () => {
    const m = qrMatrix(data.verifyUrl);
    expect(m.length).toBeGreaterThanOrEqual(21);
    expect(m.every((row) => row.length === m.length)).toBe(true);
    // Finder pattern corner
    expect(m[0]!.slice(0, 7).every(Boolean)).toBe(true);
  });
});
