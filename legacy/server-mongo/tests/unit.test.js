import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSigningInput,
  buildVerifyRelativeUrl,
  signCertificatePayload,
  verifyCertificateSignature,
} from '../src/services/cryptoService.js';
import { buildCertificatePdfBuffer } from '../src/services/certificateService.js';
import { authorizeRoles } from '../src/middleware/authorizeRoles.js';

describe('MetriVerify Unit Tests (Crypto, Role Guard & PDF/QR Builder)', () => {
  it('signs and verifies HMAC-SHA256 tags with key rotation and rejects tampered fields', () => {
    const expiryDate = new Date('2027-06-01T00:00:00.000Z');
    const certNumber = 'MV-CERT-2026-100001';
    const serialNumber = 'GVR-JAL-2026-001';

    const input = buildSigningInput(certNumber, serialNumber, expiryDate);
    assert.equal(input, 'MV-CERT-2026-100001|GVR-JAL-2026-001|2027-06-01T00:00:00.000Z');

    // Sign with legacy k1 key
    const signedK1 = signCertificatePayload({ certNumber, serialNumber, expiryDate, keyId: 'k1' });
    const url = buildVerifyRelativeUrl({ certNumber, sig: signedK1.tag, keyId: signedK1.keyId });
    assert.ok(url.includes(`kid=k1`));

    // Verify valid k1 tag
    assert.deepEqual(
      verifyCertificateSignature({
        certNumber,
        serialNumber,
        expiryDate,
        sig: signedK1.tag,
        keyId: 'k1',
      }),
      { valid: true }
    );

    // Tampered certNumber fails
    assert.equal(
      verifyCertificateSignature({
        certNumber: 'MV-CERT-2026-999999',
        serialNumber,
        expiryDate,
        sig: signedK1.tag,
        keyId: 'k1',
      }).valid,
      false
    );

    // Tampered serialNumber fails
    assert.equal(
      verifyCertificateSignature({
        certNumber,
        serialNumber: 'TAMPERED-SN',
        expiryDate,
        sig: signedK1.tag,
        keyId: 'k1',
      }).valid,
      false
    );

    // Tampered expiryDate fails
    assert.equal(
      verifyCertificateSignature({
        certNumber,
        serialNumber,
        expiryDate: new Date('2029-06-01T00:00:00.000Z'),
        sig: signedK1.tag,
        keyId: 'k1',
      }).valid,
      false
    );

    // Wrong keyId fails
    assert.equal(
      verifyCertificateSignature({
        certNumber,
        serialNumber,
        expiryDate,
        sig: signedK1.tag,
        keyId: 'k2',
      }).valid,
      false
    );
  });

  it('enforces authorizeRoles middleware (Listing 2)', () => {
    const guard = authorizeRoles('admin', 'officer');
    let nextCalled = false;
    let statusSent = null;
    let bodySent = null;

    const makeRes = () => ({
      status(code) {
        statusSent = code;
        return {
          json(payload) {
            bodySent = payload;
          },
        };
      },
    });

    guard({ user: { role: 'merchant' } }, makeRes(), () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(statusSent, 403);
    assert.deepEqual(bodySent, { error: 'Access denied' });

    nextCalled = false;
    statusSent = null;
    guard({ user: { role: 'officer' } }, makeRes(), () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
    assert.equal(statusSent, null);
  });

  it('generates PDF certificate with EC-Level-H QR code under 500 ms (Table IV)', async () => {
    const start = performance.now();
    const buf = await buildCertificatePdfBuffer({
      certificate: {
        certNumber: 'MV-CERT-2026-100001',
        keyId: 'k2',
        status: 'VALID',
        issueDate: new Date('2026-06-01T00:00:00.000Z'),
        expiryDate: new Date('2027-06-01T00:00:00.000Z'),
      },
      instrument: {
        serialNumber: 'GVR-JAL-2026-001',
        type: 'fuel_dispenser',
        manufacturer: 'Gilbarco',
        model: 'Encore 500S',
        capacity: '50 L/min',
        accuracyClass: 'Class 0.5',
        jurisdiction: 'Jalandhar-Central',
        location: 'GT Road, Jalandhar',
      },
      owner: { name: 'Rajesh Sharma', phone: '+91-9876500001' },
      officer: { name: 'Vikram Singh' },
      inspection: {
        inspectionDate: new Date('2026-06-01T00:00:00.000Z'),
        observations: {
          zeroError: '0 mL',
          repeatability: '±2 mL',
          measuredError: '+4 mL',
          mpeLimit: '±25 mL',
          sealNumber: 'PB-LM-88412',
        },
      },
      verifyFullUrl: 'http://localhost:5173/verify/MV-CERT-2026-100001?sig=abc&kid=k2',
    });
    const elapsed = performance.now() - start;
    console.log(`Unit PDF+QR generation time: ${elapsed.toFixed(2)} ms`);
    assert.ok(Buffer.isBuffer(buf));
    assert.equal(buf.subarray(0, 4).toString('utf8'), '%PDF');
    assert.ok(elapsed < 500, `PDF generation took ${elapsed} ms (> 500 ms)`);
  });
});
