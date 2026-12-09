import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { seedDatabaseIfEmpty } from '../src/seed/seedData.js';
import { Certificate } from '../src/models/Certificate.js';
import { Instrument } from '../src/models/Instrument.js';
import { ReminderLog } from '../src/models/ReminderLog.js';
import { signCertificatePayload } from '../src/services/cryptoService.js';
import { runExpirySweep } from '../src/services/expiryService.js';

const SAMPLE_PHOTO =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

let app;
let merchantToken;
let merchant2Token;
let officerToken;
let labToken;
let adminToken;

async function loginAs(email) {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'MetriVerify@2026' });
  assert.equal(res.status, 200);
  return res.body.token;
}

describe('MetriVerify Security, State Machine, Cryptography & Expiry Suite', () => {
  before(async () => {
    await connectDatabase({ useMemory: true });
    await seedDatabaseIfEmpty();
    app = createApp({ verifyRateLimitMax: 100 });
    merchantToken = await loginAs('merchant@metriverify.in');
    merchant2Token = await loginAs('merchant2@metriverify.in');
    officerToken = await loginAs('officer@metriverify.in');
    labToken = await loginAs('lab@metriverify.in');
    adminToken = await loginAs('admin@metriverify.in');
  });

  after(async () => {
    await disconnectDatabase();
  });

  it('enforces RBAC on protected routes (Listing 2 & Table IV Access Control)', async () => {
    // Unauthenticated rejected
    const noAuth = await request(app).get('/api/instruments');
    assert.equal(noAuth.status, 401);

    // Merchant cannot assign applications, inspect, or access admin overview
    const assignAttempt = await request(app)
      .patch('/api/applications/000000000000000000000001/assign')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send({ officerId: '000000000000000000000002' });
    assert.equal(assignAttempt.status, 403);
    assert.equal(assignAttempt.body.error, 'Access denied');

    const adminOverviewAttempt = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${officerToken}`);
    assert.equal(adminOverviewAttempt.status, 403);

    // Officer cannot register an instrument
    const instAttempt = await request(app)
      .post('/api/instruments')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ serialNumber: 'ILLEGAL-01' });
    assert.equal(instAttempt.status, 403);

    // Lab cannot approve/decide applications
    const decideAttempt = await request(app)
      .patch('/api/applications/000000000000000000000001/decision')
      .set('Authorization', `Bearer ${labToken}`)
      .send({ decision: 'approved' });
    assert.equal(decideAttempt.status, 403);
  });

  it('prevents Broken Object-Level Authorization (BOLA) across merchants', async () => {
    const m1Instruments = await request(app)
      .get('/api/instruments')
      .set('Authorization', `Bearer ${merchantToken}`);
    assert.equal(m1Instruments.status, 200);
    const m1InstId = m1Instruments.body.instruments[0]._id;

    // Merchant 2 tries to view Merchant 1's instrument
    const crossRead = await request(app)
      .get(`/api/instruments/${m1InstId}`)
      .set('Authorization', `Bearer ${merchant2Token}`);
    assert.equal(crossRead.status, 403);

    // Merchant 2 tries to download Merchant 1's PDF certificate
    const crossPdf = await request(app)
      .get('/api/certificates/MV-CERT-2026-100001/pdf')
      .set('Authorization', `Bearer ${merchant2Token}`);
    assert.equal(crossPdf.status, 403);
  });

  it('rejects duplicate instrument serial numbers and enforces state machine invariants', async () => {
    // Duplicate serial number
    const dupRes = await request(app)
      .post('/api/instruments')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send({
        type: 'weighing_scale',
        manufacturer: 'Avery',
        model: 'X1',
        serialNumber: 'GVR-JAL-2026-001',
        capacity: '100 kg',
        location: 'Test',
      });
    assert.equal(dupRes.status, 409);

    // Register fresh instrument
    const instRes = await request(app)
      .post('/api/instruments')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send({
        type: 'weighing_scale',
        manufacturer: 'Essae',
        model: 'DS-852',
        serialNumber: 'ESS-TEST-STATE-001',
        capacity: '60 kg',
        location: 'Jalandhar Main Bazaar',
        jurisdiction: 'Jalandhar-Central',
      });
    assert.equal(instRes.status, 201);
    const instrumentId = instRes.body.instrument._id;

    // File application -> status: submitted
    const appRes = await request(app)
      .post('/api/applications')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send({ instrumentId, verificationType: 'initial' });
    assert.equal(appRes.status, 201);
    const appId = appRes.body.application._id;
    assert.equal(appRes.body.application.status, 'submitted');

    // Attempt to skip inspection and approve directly -> 409
    const skipAttempt = await request(app)
      .patch(`/api/applications/${appId}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'approved' });
    assert.equal(skipAttempt.status, 409);

    // Attempt to issue certificate directly -> 409
    const directIssue = await request(app)
      .post(`/api/certificates/issue/${appId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(directIssue.status, 409);

    // Assign to officer -> status: assigned
    const officersRes = await request(app)
      .get('/api/admin/officers')
      .set('Authorization', `Bearer ${adminToken}`);
    const officer = officersRes.body.officers.find((o) => o.email === 'officer@metriverify.in');

    const assignRes = await request(app)
      .patch(`/api/applications/${appId}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ officerId: officer._id });
    assert.equal(assignRes.status, 200);
    assert.equal(assignRes.body.application.status, 'assigned');

    // Attempt inspection without photos -> 400
    const noPhotoRes = await request(app)
      .post('/api/inspections')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        applicationId: appId,
        observations: {
          zeroError: '0 g',
          repeatability: '0 g',
          mpeLimit: '±20 g',
          measuredError: '2 g',
        },
        result: 'PASS',
        photos: [],
      });
    assert.equal(noPhotoRes.status, 400);

    // Submit valid inspection with photo -> status: inspected
    const inspRes = await request(app)
      .post('/api/inspections')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        applicationId: appId,
        observations: {
          zeroError: '0 g',
          repeatability: '±2 g',
          eccentricLoading: '±3 g',
          mpeLimit: '±20 g',
          measuredError: '4 g',
          sealNumber: 'PB-TEST-101',
        },
        result: 'PASS',
        photos: [{ filename: 'scale.png', dataUrl: SAMPLE_PHOTO }],
      });
    assert.equal(inspRes.status, 201);
    assert.equal(inspRes.body.application.status, 'inspected');

    // Approve application -> status: approved + Certificate issued
    const approveRes = await request(app)
      .patch(`/api/applications/${appId}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'approved' });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.application.status, 'approved');
    assert.ok(approveRes.body.certificate.certNumber);

    // Download generated PDF certificate
    const pdfRes = await request(app)
      .get(`/api/certificates/${approveRes.body.certificate.certNumber}/pdf`)
      .set('Authorization', `Bearer ${merchantToken}`);
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers['content-type'], 'application/pdf');
    assert.ok(pdfRes.body.length > 500);
  });

  it('detects tampering on every signed field and tag, while supporting key rotation and live revocation', async () => {
    const cert = await Certificate.findOne({ certNumber: 'MV-CERT-2026-100001' }).populate('instrumentId');
    const url = new URL(cert.qrPayload);
    const validSig = url.searchParams.get('sig');
    const validKid = url.searchParams.get('kid');

    // 1. Valid QR (uses legacy k1 key while active key is k2 -> key rotation works!)
    const validRes = await request(app).get(
      `/api/verify/${cert.certNumber}?sig=${validSig}&kid=${validKid}`
    );
    assert.equal(validRes.status, 200);
    assert.equal(validRes.body.authentic, true);
    assert.equal(validRes.body.verdict, 'VALID');

    // 2. Altered tag -> INVALID
    const alteredTag = `${validSig.slice(0, -4)}AAAA`;
    const badTagRes = await request(app).get(
      `/api/verify/${cert.certNumber}?sig=${alteredTag}&kid=${validKid}`
    );
    assert.equal(badTagRes.body.authentic, false);
    assert.equal(badTagRes.body.verdict, 'INVALID');

    // 3. Altered certNumber signed payload -> INVALID
    const forgedCertSig = signCertificatePayload({
      certNumber: 'MV-CERT-2026-999999',
      serialNumber: cert.instrumentId.serialNumber,
      expiryDate: cert.expiryDate,
      keyId: validKid,
    }).tag;
    const badCertRes = await request(app).get(
      `/api/verify/${cert.certNumber}?sig=${forgedCertSig}&kid=${validKid}`
    );
    assert.equal(badCertRes.body.authentic, false);
    assert.equal(badCertRes.body.verdict, 'INVALID');

    // 4. Altered serialNumber signed payload -> INVALID
    const forgedSerialSig = signCertificatePayload({
      certNumber: cert.certNumber,
      serialNumber: 'FAKE-SERIAL-999',
      expiryDate: cert.expiryDate,
      keyId: validKid,
    }).tag;
    const badSerialRes = await request(app).get(
      `/api/verify/${cert.certNumber}?sig=${forgedSerialSig}&kid=${validKid}`
    );
    assert.equal(badSerialRes.body.authentic, false);
    assert.equal(badSerialRes.body.verdict, 'INVALID');

    // 5. Altered expiryDate signed payload -> INVALID
    const forgedExpirySig = signCertificatePayload({
      certNumber: cert.certNumber,
      serialNumber: cert.instrumentId.serialNumber,
      expiryDate: new Date(Date.now() + 999 * 86400000),
      keyId: validKid,
    }).tag;
    const badExpiryRes = await request(app).get(
      `/api/verify/${cert.certNumber}?sig=${forgedExpirySig}&kid=${validKid}`
    );
    assert.equal(badExpiryRes.body.authentic, false);
    assert.equal(badExpiryRes.body.verdict, 'INVALID');

    // 6. Live revocation reflected immediately without changing QR
    const revokeRes = await request(app)
      .patch(`/api/certificates/${cert.certNumber}/revoke`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Tampered physical seal' });
    assert.equal(revokeRes.status, 200);

    const verifyAfterRevoke = await request(app).get(
      `/api/verify/${cert.certNumber}?sig=${validSig}&kid=${validKid}`
    );
    assert.equal(verifyAfterRevoke.body.authentic, true);
    assert.equal(verifyAfterRevoke.body.verdict, 'REVOKED');
  });

  it('transitions EXPIRING_SOON and EXPIRED and deduplicates reminders at 30, 15, 0 days', async () => {
    const beforeCount = await ReminderLog.countDocuments();
    // Second sweep on same day should queue 0 duplicate reminders
    const secondSweep = await runExpirySweep(new Date());
    assert.equal(secondSweep.remindersQueued, 0);
    const afterCount = await ReminderLog.countDocuments();
    assert.equal(afterCount, beforeCount);

    // Advance clock by 15 days -> MV-CERT-2025-900012 (was 12 days left) becomes EXPIRED!
    const futureNow = new Date(Date.now() + 15 * 86400000);
    const futureSweep = await runExpirySweep(futureNow);
    assert.ok(futureSweep.markedExpired >= 1);

    const updatedCert = await Certificate.findOne({ certNumber: 'MV-CERT-2025-900012' });
    assert.equal(updatedCert.status, 'EXPIRED');
    const updatedInst = await Instrument.findById(updatedCert.instrumentId);
    assert.equal(updatedInst.status, 'expired');
  });

  it('provides role-scoped AI chatbot responses without leaking cross-merchant records', async () => {
    // Public suggestions & query work without token
    const sugRes = await request(app).get('/api/chatbot/suggestions');
    assert.equal(sugRes.status, 200);
    assert.equal(sugRes.body.role, 'public');
    assert.ok(sugRes.body.suggestions.length > 0);

    const publicAsk = await request(app)
      .post('/api/chatbot/ask')
      .send({ message: 'How does HMAC QR tamper detection work?' });
    assert.equal(publicAsk.status, 200);
    assert.equal(publicAsk.body.role, 'public');
    assert.match(publicAsk.body.reply, /HMAC-SHA256/);

    // Merchant 1 expiring check only includes Merchant 1 certs, never Merchant 2's weighbridge cert (MV-CERT-2025-800005)
    const m1Ask = await request(app)
      .post('/api/chatbot/ask')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send({ message: 'Which of my certificates are expiring or expired?' });
    assert.equal(m1Ask.status, 200);
    assert.equal(m1Ask.body.role, 'merchant');
    assert.ok(!m1Ask.body.reply.includes('MV-CERT-2025-800005'));

    // Admin summary
    const adminAsk = await request(app)
      .post('/api/chatbot/ask')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ message: 'Give me a directorate status summary' });
    assert.equal(adminAsk.status, 200);
    assert.equal(adminAsk.body.role, 'admin');
    assert.match(adminAsk.body.reply, /Directorate Live Snapshot/);
  });

  it('allows assigned inspector (officer) to approve inspected application and auto-generate signed PDF + unique QR', async () => {
    const appsRes = await request(app)
      .get('/api/applications')
      .set('Authorization', `Bearer ${officerToken}`);
    const inspectedApp = appsRes.body.applications.find((a) => a.status === 'inspected');
    assert.ok(inspectedApp, 'Expected seeded inspected application for officer1');

    // Lab assigned application cannot be decided by officer1 (object-level check)
    const labApp = (
      await request(app).get('/api/applications').set('Authorization', `Bearer ${labToken}`)
    ).body.applications.find((a) => a.status === 'assigned');
    assert.ok(labApp);

    const crossOfficerDecision = await request(app)
      .patch(`/api/applications/${labApp._id}/decision`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ decision: 'approved' });
    assert.equal(crossOfficerDecision.status, 403);

    // Assigned officer approves their inspected application -> auto-issues certificate + PDF + QR
    const approveRes = await request(app)
      .patch(`/api/applications/${inspectedApp._id}/decision`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ decision: 'approved', notes: 'Verified on site by LMO' });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.application.status, 'approved');
    assert.ok(approveRes.body.certificate?.certNumber);
    assert.ok(approveRes.body.certificate?.instrumentId?.serialNumber);

    // Generated QR URL verifies publicly as VALID
    const qrUrl = new URL(approveRes.body.certificate.qrPayload);
    const verifyRes = await request(app).get(
      `/api/verify/${approveRes.body.certificate.certNumber}${qrUrl.search}`
    );
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.authentic, true);
    assert.equal(verifyRes.body.verdict, 'VALID');

    // PDF downloads cleanly
    const pdfRes = await request(app)
      .get(`/api/certificates/${approveRes.body.certificate.certNumber}/pdf`)
      .set('Authorization', `Bearer ${officerToken}`);
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers['content-type'], 'application/pdf');
  });
});
