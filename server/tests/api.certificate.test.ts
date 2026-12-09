import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { expiryFor, todayInAppZone } from '../src/domain/certificate.js';
import { USERS } from './helpers/fakes.js';
import { approvedCase, auth, driveToInspected, inspectedCase } from './helpers/cases.js';

async function issued(opts: Parameters<typeof approvedCase>[0] = {}) {
  const c = await approvedCase(opts);
  const res = await request(c.app).post(`/api/v1/applications/${c.id}/certificate`).set(auth('approver'));
  expect(res.status).toBe(201);
  return { ...c, cert: res.body.data };
}

const sealOf = (verifyUrl: string) => new URL(verifyUrl).searchParams.get('s')!;
const verify = (app: Parameters<typeof request>[0], no: string, q: string) => request(app).get(`/api/v1/public/verify/${no}?${q}`);

describe('issuing certificates', () => {
  it('issues a signed certificate with its PDF and closes the case', async () => {
    const { app, id, instrumentId, cert, workflow } = await issued();
    const today = todayInAppZone();
    expect(cert).toMatchObject({
      status: 'VALID',
      issueDate: today,
      expiryDate: expiryFor(today, 12),
      applicationId: id,
      hasPdf: true,
      keyId: 'k2',
      instrument: { serialNumber: 'ET-2026-00417' },
      allowedActions: ['downloadPdf'],
    });
    expect(cert.certificateNumber).toMatch(/^MV-\d{4}-\d{6}$/);
    expect(cert.verifyUrl).toMatch(new RegExp(`^http://localhost:5173/verify/${cert.certificateNumber}\\?s=[A-Za-z0-9_-]{43}$`));
    expect(cert).not.toHaveProperty('signature');
    expect(cert).not.toHaveProperty('pdfPath');

    const pdf = [...workflow.storedPdfs.values()][0]!;
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe('%PDF-');

    const app2 = await request(app).get(`/api/v1/applications/${id}`).set(auth('merchant'));
    expect(app2.body.data.status).toBe('CERTIFICATE_ISSUED');
    const instr = await request(app).get(`/api/v1/instruments/${instrumentId}`).set(auth('merchant'));
    expect(instr.body.data.status).toBe('verified');
  });

  it('refuses to issue twice or before approval', async () => {
    const { app, id } = await issued();
    expect((await request(app).post(`/api/v1/applications/${id}/certificate`).set(auth('approver'))).status).toBe(409);
    const early = await inspectedCase();
    const res = await request(early.app).post(`/api/v1/applications/${early.id}/certificate`).set(auth('approver'));
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/INSPECTED/);
  });

  it('allows only approval authority, never the inspecting officer, never another jurisdiction', async () => {
    const c = await approvedCase();
    for (const who of ['merchant', 'officer', 'lab', 'adminNoApproval'] as const) {
      expect((await request(c.app).post(`/api/v1/applications/${c.id}/certificate`).set(auth(who))).status, who).toBe(403);
    }
    expect((await request(c.app).post(`/api/v1/applications/${c.id}/certificate`).set(auth('approverOther'))).status).toBe(404);

    const own = await approvedCase({ officer: 'approver' });
    const res = await request(own.app).post(`/api/v1/applications/${own.id}/certificate`).set(auth('approver'));
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/inspecting officer/);
  });

  it('accepts no client-supplied certificate fields', async () => {
    const c = await approvedCase();
    const res = await request(c.app)
      .post(`/api/v1/applications/${c.id}/certificate`)
      .set(auth('approver'))
      .send({ expiryDate: '2099-12-31' });
    expect(res.status).toBe(400);
  });

  it('keeps the certificate if the PDF cannot be stored, and produces it later', async () => {
    const c = await approvedCase();
    c.workflow.fileStore.failPuts = true;
    const res = await request(c.app).post(`/api/v1/applications/${c.id}/certificate`).set(auth('approver'));
    expect(res.status).toBe(201);
    expect(res.body.data.hasPdf).toBe(false);

    c.workflow.fileStore.failPuts = false;
    const pdf = await request(c.app).get(`/api/v1/certificates/${res.body.data.id}/pdf`).set(auth('merchant'));
    expect(pdf.status).toBe(200);
    expect(pdf.body.data).toMatchObject({ fileName: `${res.body.data.certificateNumber}.pdf`, expiresInSeconds: 300 });
    const after = await request(c.app).get(`/api/v1/certificates/${res.body.data.id}`).set(auth('merchant'));
    expect(after.body.data.hasPdf).toBe(true);
  });
});

describe('certificate access', () => {
  it('scopes lists and documents to the owner', async () => {
    const { app, cert } = await issued();
    const mine = await request(app).get('/api/v1/certificates').set(auth('merchant'));
    expect(mine.body.data.map((c: { id: string }) => c.id)).toEqual([cert.id]);
    expect((await request(app).get('/api/v1/certificates').set(auth('merchant2'))).body.data).toEqual([]);
    expect((await request(app).get(`/api/v1/certificates/${cert.id}`).set(auth('merchant2'))).status).toBe(404);
    expect((await request(app).get(`/api/v1/certificates/${cert.id}/pdf`).set(auth('merchant2'))).status).toBe(404);
    const pdf = await request(app).get(`/api/v1/certificates/${cert.id}/pdf`).set(auth('merchant'));
    expect(pdf.headers['cache-control']).toBe('no-store');
    expect(pdf.body.data.url).toContain('download=');
  });

  it('validates list filters', async () => {
    const { app } = await issued();
    expect((await request(app).get('/api/v1/certificates?status=valid').set(auth('merchant'))).status).toBe(200);
    expect((await request(app).get('/api/v1/certificates?status=FORGED').set(auth('merchant'))).status).toBe(400);
    expect((await request(app).get('/api/v1/certificates?expiringWithinDays=-1').set(auth('merchant'))).status).toBe(400);
  });
});

describe('revocation', () => {
  it('lets an admin revoke with a reason, once', async () => {
    const { app, cert } = await issued();
    expect((await request(app).post(`/api/v1/certificates/${cert.id}/revoke`).set(auth('admin')).send({ reason: 'bad' })).status).toBe(400);
    expect((await request(app).post(`/api/v1/certificates/${cert.id}/revoke`).set(auth('merchant')).send({ reason: 'Seal tampered at site' })).status).toBe(403);
    const res = await request(app).post(`/api/v1/certificates/${cert.id}/revoke`).set(auth('admin')).send({ reason: 'Seal tampered at site' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'REVOKED', revokedReason: 'Seal tampered at site', allowedActions: ['downloadPdf'] });
    expect((await request(app).post(`/api/v1/certificates/${cert.id}/revoke`).set(auth('admin')).send({ reason: 'Seal tampered at site' })).status).toBe(409);

    const v = await verify(app, cert.certificateNumber, `s=${sealOf(cert.verifyUrl)}`);
    expect(v.body.data).toMatchObject({ result: 'REVOKED', certificate: { revokedOn: expect.any(String) } });
  });
});

describe('public verification', () => {
  it('verifies from the QR code without signing in', async () => {
    const { app, cert } = await issued();
    const res = await verify(app, cert.certificateNumber, `s=${sealOf(cert.verifyUrl)}`);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toMatchObject({
      result: 'VALID',
      certificate: {
        certificateNumber: cert.certificateNumber,
        serialNumber: 'ET-2026-00417',
        manufacturer: 'Essae Teraoka',
        jurisdiction: 'Jalandhar Central',
        revokedOn: null,
      },
    });
    const body = JSON.stringify(res.body);
    expect(body).not.toContain(USERS.merchant.fullName);
    expect(body).not.toContain(USERS.merchant.email);
    expect(body).not.toContain(sealOf(cert.verifyUrl));
  });

  it('accepts a typed number and serial, in any case or spacing', async () => {
    const { app, cert } = await issued();
    const res = await verify(app, cert.certificateNumber.toLowerCase(), 'serial=et-2026%2000417');
    expect(res.body.data.result).toBe('VALID');
  });

  it('reports altered QR seals as INVALID and reveals nothing', async () => {
    const { app, cert } = await issued();
    const seal = sealOf(cert.verifyUrl);
    const forged = (seal[0] === 'A' ? 'B' : 'A') + seal.slice(1);
    const res = await verify(app, cert.certificateNumber, `s=${forged}`);
    expect(res.body.data).toMatchObject({ result: 'INVALID', certificate: null });
    expect((await verify(app, cert.certificateNumber, 's=short')).body.data.result).toBe('INVALID');
  });

  it('does not confirm a number without the matching serial', async () => {
    const { app, cert } = await issued();
    const wrong = await verify(app, cert.certificateNumber, 'serial=XYZ-1');
    const missing = await verify(app, 'MV-2026-999999', 'serial=ET-2026-00417');
    expect(wrong.body.data).toEqual({ ...missing.body.data, checkedAt: wrong.body.data.checkedAt });
    expect(wrong.body.data).toMatchObject({ result: 'NOT_FOUND', certificate: null });
  });

  it('validates the request', async () => {
    const { app, cert } = await issued();
    expect((await request(app).get(`/api/v1/public/verify/${cert.certificateNumber}`)).status).toBe(400);
    expect((await verify(app, 'not-a-number', 'serial=x')).status).toBe(400);
    expect((await verify(app, cert.certificateNumber, 'serial=x&extra=1')).status).toBe(400);
  });

  it('detects a tampered database record', async () => {
    const { app, cert, workflow } = await issued();
    workflow.certificateStore.get(cert.id)!.expiryDate = '2099-12-31';
    workflow.certificateStore.get(cert.id)!.pdfPath = null;
    const res = await verify(app, cert.certificateNumber, `s=${sealOf(cert.verifyUrl)}`);
    expect(res.body.data).toMatchObject({ result: 'INVALID', certificate: null });
    const pdf = await request(app).get(`/api/v1/certificates/${cert.id}/pdf`).set(auth('merchant'));
    expect(pdf.status).toBe(409);
  });

  it('marks the old certificate SUPERSEDED after re-verification', async () => {
    const first = await issued();
    const app2 = await driveToInspected(first, first.instrumentId, { verificationType: 'periodic' });
    await request(first.app).post(`/api/v1/applications/${app2}/decision`).set(auth('admin')).send({ decision: 'APPROVED' });
    const second = await request(first.app).post(`/api/v1/applications/${app2}/certificate`).set(auth('approver'));
    expect(second.status).toBe(201);

    const old = await verify(first.app, first.cert.certificateNumber, `s=${sealOf(first.cert.verifyUrl)}`);
    expect(old.body.data).toMatchObject({ result: 'SUPERSEDED', certificate: { supersededBy: second.body.data.certificateNumber } });
    const fresh = await verify(first.app, second.body.data.certificateNumber, `s=${sealOf(second.body.data.verifyUrl)}`);
    expect(fresh.body.data.result).toBe('VALID');
  });

  it('rate-limits verification per client', async () => {
    const { app, cert } = await issued();
    const codes: number[] = [];
    for (let i = 0; i < 31; i += 1) codes.push((await verify(app, cert.certificateNumber, 'serial=ET-2026-00417')).status);
    expect(codes.slice(0, 30).every((c) => c === 200)).toBe(true);
    expect(codes[30]).toBe(429);
  });
});
