import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { CHECKLIST_KEYS } from '../src/domain/inspection.js';
import { buildTestApp, JUR, tokenFor, USERS } from './helpers/fakes.js';

type Key = Parameters<typeof tokenFor>[0];
const auth = (key: Key) => ({ Authorization: `Bearer ${tokenFor(key)}` });

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0]);
const today = () => new Date().toISOString().slice(0, 10);

const fullDraft = () => ({
  inspectionDate: today(),
  result: 'PASS',
  remarks: '',
  checklist: Object.fromEntries(CHECKLIST_KEYS.map((k) => [k, 'pass'])),
  observations: { referenceStandards: 'F1 weights set #4471', mpeApplied: '±5 g', zeroError: '0 g' },
});

async function submittedCase() {
  const ctx = buildTestApp();
  const reg = await request(ctx.app)
    .post('/api/v1/instruments')
    .set(auth('merchant'))
    .send({
      instrumentType: 'weighing_scale',
      manufacturer: 'Essae Teraoka',
      model: 'DS-852',
      serialNumber: 'ET-2026-00417',
      capacity: '30 kg',
      location: 'Shop 14, Model Town Market',
      jurisdictionId: JUR,
    });
  const app = await request(ctx.app)
    .post('/api/v1/applications')
    .set(auth('merchant'))
    .send({ instrumentId: reg.body.data.id, verificationType: 'initial' });
  return { ...ctx, applicationId: app.body.data.id as string };
}

async function assignedCase() {
  const ctx = await submittedCase();
  const res = await request(ctx.app)
    .post(`/api/v1/applications/${ctx.applicationId}/assign`)
    .set(auth('admin'))
    .send({ officerId: USERS.officer.id });
  expect(res.status).toBe(200);
  return ctx;
}

async function uploadPhoto(ctx: Awaited<ReturnType<typeof assignedCase>>, bytes = PNG, contentType = 'image/png') {
  const prep = await request(ctx.app)
    .post(`/api/v1/applications/${ctx.applicationId}/inspection/photo-uploads`)
    .set(auth('officer'))
    .send({ contentType, sizeBytes: bytes.length });
  expect(prep.status).toBe(201);
  ctx.workflow.putObject(prep.body.data.path, bytes);
  return request(ctx.app)
    .post(`/api/v1/applications/${ctx.applicationId}/inspection/photos`)
    .set(auth('officer'))
    .send({ path: prep.body.data.path, caption: 'Front panel and data plate' });
}

describe('assignment (admin)', () => {
  it('lists only same-jurisdiction officers', async () => {
    const { app, applicationId } = await submittedCase();
    const res = await request(app).get(`/api/v1/applications/${applicationId}/assignees?role=officer`).set(auth('admin'));
    expect(res.status).toBe(200);
    const ids = res.body.data.map((o: { id: string }) => o.id).sort();
    expect(ids).toEqual([USERS.officer.id, USERS.officer2.id, USERS.approver.id].sort());
  });

  it('assigns an officer and shows the next actions', async () => {
    const { app, applicationId } = await submittedCase();
    const res = await request(app)
      .post(`/api/v1/applications/${applicationId}/assign`)
      .set(auth('admin'))
      .send({ officerId: USERS.officer.id });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ASSIGNED', assignedOfficerId: USERS.officer.id });
    expect(res.body.data.allowedActions).toEqual(['reassignOfficer', 'assignLab']);
  });

  it('refuses officers from another jurisdiction', async () => {
    const { app, applicationId } = await submittedCase();
    const res = await request(app)
      .post(`/api/v1/applications/${applicationId}/assign`)
      .set(auth('admin'))
      .send({ officerId: USERS.officerOther.id });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/jurisdiction/);
  });

  it.each(['merchant', 'officer', 'lab'] as const)('denies assignment to %s', async (role) => {
    const { app, applicationId } = await submittedCase();
    const list = await request(app).get(`/api/v1/applications/${applicationId}/assignees`).set(auth(role));
    expect(list.status).toBe(403);
    const assign = await request(app)
      .post(`/api/v1/applications/${applicationId}/assign`)
      .set(auth(role))
      .send({ officerId: USERS.officer.id });
    expect(assign.status).toBe(403);
  });

  it('assigns a laboratory only once an officer is assigned', async () => {
    const { app, applicationId } = await submittedCase();
    const early = await request(app)
      .post(`/api/v1/applications/${applicationId}/lab-assignments`)
      .set(auth('admin'))
      .send({ labUserId: USERS.lab.id });
    expect(early.status).toBe(409);
    await request(app).post(`/api/v1/applications/${applicationId}/assign`).set(auth('admin')).send({ officerId: USERS.officer.id });
    const ok = await request(app)
      .post(`/api/v1/applications/${applicationId}/lab-assignments`)
      .set(auth('admin'))
      .send({ labUserId: USERS.lab.id });
    expect(ok.status).toBe(201);
  });
});

describe('inspection drafts', () => {
  it('lets only the assigned officer save a draft', async () => {
    const { app, applicationId } = await assignedCase();
    const other = await request(app).put(`/api/v1/applications/${applicationId}/inspection`).set(auth('officer2')).send(fullDraft());
    expect(other.status).toBe(404);
    const merchant = await request(app).put(`/api/v1/applications/${applicationId}/inspection`).set(auth('merchant')).send(fullDraft());
    expect(merchant.status).toBe(403);
    const mine = await request(app).put(`/api/v1/applications/${applicationId}/inspection`).set(auth('officer')).send(fullDraft());
    expect(mine.status).toBe(200);
    expect(mine.body.data).toMatchObject({ canEdit: true, inspection: { status: 'DRAFT', result: 'PASS' } });
    expect(mine.body.data.missing).toEqual([{ path: 'photos', message: 'Add at least one photograph of the instrument' }]);
  });

  it('accepts a partial draft and reports what is missing', async () => {
    const { app, applicationId } = await assignedCase();
    const res = await request(app).put(`/api/v1/applications/${applicationId}/inspection`).set(auth('officer')).send({ remarks: 'Arrived on site 10:30' });
    expect(res.status).toBe(200);
    expect(res.body.data.missing.length).toBeGreaterThan(5);
  });

  it('validates checklist keys, answers and dates', async () => {
    const { app, applicationId } = await assignedCase();
    for (const body of [
      { checklist: { madeUpItem: 'pass' } },
      { checklist: { sealsIntact: 'maybe' } },
      { inspectionDate: '08/12/2026' },
      { observations: { secretField: 'x' } },
      { result: 'APPROVED' },
    ]) {
      const res = await request(app).put(`/api/v1/applications/${applicationId}/inspection`).set(auth('officer')).send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  it('hides a draft from the merchant', async () => {
    const { app, applicationId } = await assignedCase();
    await request(app).put(`/api/v1/applications/${applicationId}/inspection`).set(auth('officer')).send(fullDraft());
    const res = await request(app).get(`/api/v1/applications/${applicationId}/inspection`).set(auth('merchant'));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ inspection: null, photos: [], canEdit: false, missing: [] });
  });
});

describe('inspection photos', () => {
  it('issues a signed upload URL for a namespaced path', async () => {
    const ctx = await assignedCase();
    const res = await request(ctx.app)
      .post(`/api/v1/applications/${ctx.applicationId}/inspection/photo-uploads`)
      .set(auth('officer'))
      .send({ contentType: 'image/jpeg', sizeBytes: 250_000 });
    expect(res.status).toBe(201);
    expect(res.body.data.path).toMatch(new RegExp(`^${ctx.applicationId}/[0-9a-f-]{36}/[0-9a-f-]{36}\\.jpg$`));
    expect(res.body.data.bucket).toBe('inspection-photos');
  });

  it('rejects oversize or non-image uploads before issuing a URL', async () => {
    const { app, applicationId } = await assignedCase();
    const big = await request(app)
      .post(`/api/v1/applications/${applicationId}/inspection/photo-uploads`)
      .set(auth('officer'))
      .send({ contentType: 'image/png', sizeBytes: 11 * 1024 * 1024 });
    expect(big.status).toBe(400);
    const svg = await request(app)
      .post(`/api/v1/applications/${applicationId}/inspection/photo-uploads`)
      .set(auth('officer'))
      .send({ contentType: 'image/svg+xml', sizeBytes: 100 });
    expect(svg.status).toBe(400);
  });

  it('attaches a verified image and returns a signed download URL', async () => {
    const ctx = await assignedCase();
    const res = await uploadPhoto(ctx);
    expect(res.status).toBe(201);
    expect(res.body.data.photos).toHaveLength(1);
    expect(res.body.data.photos[0]).toMatchObject({ contentType: 'image/png', sizeBytes: PNG.length, caption: 'Front panel and data plate' });
    expect(res.body.data.photos[0].url).toMatch(/^https:\/\/storage\.test\/download\//);
    expect(res.body.data.photos[0].storagePath).toBeUndefined();
  });

  it('rejects and deletes a file whose bytes are not an image, whatever it claimed', async () => {
    const ctx = await assignedCase();
    const html = new TextEncoder().encode('<html><script>alert(1)</script></html>');
    const res = await uploadPhoto(ctx, html, 'image/png');
    expect(res.status).toBe(400);
    expect(ctx.workflow.removedObjects).toHaveLength(1);
  });

  it('refuses to attach a path from another case or one never uploaded', async () => {
    const ctx = await assignedCase();
    const foreign = await request(ctx.app)
      .post(`/api/v1/applications/${ctx.applicationId}/inspection/photos`)
      .set(auth('officer'))
      .send({ path: `00000000-0000-4000-8000-000000000000/x/y.png` });
    expect(foreign.status).toBe(400);

    const prep = await request(ctx.app)
      .post(`/api/v1/applications/${ctx.applicationId}/inspection/photo-uploads`)
      .set(auth('officer'))
      .send({ contentType: 'image/png', sizeBytes: 100 });
    const missing = await request(ctx.app)
      .post(`/api/v1/applications/${ctx.applicationId}/inspection/photos`)
      .set(auth('officer'))
      .send({ path: prep.body.data.path });
    expect(missing.status).toBe(400);
    expect(missing.body.error.message).toMatch(/Upload not found/);
  });

  it('removes a draft photo and its stored file', async () => {
    const ctx = await assignedCase();
    const added = await uploadPhoto(ctx);
    const photoId = added.body.data.photos[0].id;
    const res = await request(ctx.app)
      .delete(`/api/v1/applications/${ctx.applicationId}/inspection/photos/${photoId}`)
      .set(auth('officer'));
    expect(res.status).toBe(200);
    expect(res.body.data.photos).toEqual([]);
    expect(ctx.workflow.removedObjects).toHaveLength(1);
  });
});

describe('inspection submission', () => {
  it('refuses an incomplete inspection with field-level reasons', async () => {
    const ctx = await assignedCase();
    await request(ctx.app).put(`/api/v1/applications/${ctx.applicationId}/inspection`).set(auth('officer')).send({ ...fullDraft(), result: 'FAIL' });
    const res = await request(ctx.app).post(`/api/v1/applications/${ctx.applicationId}/inspection/submit`).set(auth('officer'));
    expect(res.status).toBe(400);
    const paths = res.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(['remarks', 'photos']);
  });

  it('submits a complete inspection, moves the case to INSPECTED and freezes it', async () => {
    const ctx = await assignedCase();
    await request(ctx.app).put(`/api/v1/applications/${ctx.applicationId}/inspection`).set(auth('officer')).send(fullDraft());
    await uploadPhoto(ctx);
    const res = await request(ctx.app).post(`/api/v1/applications/${ctx.applicationId}/inspection/submit`).set(auth('officer'));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ application: { status: 'INSPECTED' }, inspection: { status: 'SUBMITTED' }, canEdit: false });

    const edit = await request(ctx.app).put(`/api/v1/applications/${ctx.applicationId}/inspection`).set(auth('officer')).send(fullDraft());
    expect(edit.status).toBe(409);
    const photo = await request(ctx.app)
      .post(`/api/v1/applications/${ctx.applicationId}/inspection/photo-uploads`)
      .set(auth('officer'))
      .send({ contentType: 'image/png', sizeBytes: 10 });
    expect(photo.status).toBe(409);

    // The merchant can now see the submitted inspection and its evidence.
    const merchantView = await request(ctx.app).get(`/api/v1/applications/${ctx.applicationId}/inspection`).set(auth('merchant'));
    expect(merchantView.body.data.inspection.result).toBe('PASS');
    expect(merchantView.body.data.photos).toHaveLength(1);

    const admin = await request(ctx.app).get(`/api/v1/applications/${ctx.applicationId}`).set(auth('admin'));
    expect(admin.body.data.allowedActions).toEqual(['decide']);
  });

  it('does not let another officer read or submit the case', async () => {
    const ctx = await assignedCase();
    expect((await request(ctx.app).get(`/api/v1/applications/${ctx.applicationId}/inspection`).set(auth('officer2'))).status).toBe(404);
    expect((await request(ctx.app).post(`/api/v1/applications/${ctx.applicationId}/inspection/submit`).set(auth('officer2'))).status).toBe(404);
  });
});

describe('laboratory findings', () => {
  async function labCase() {
    const ctx = await assignedCase();
    await request(ctx.app)
      .post(`/api/v1/applications/${ctx.applicationId}/lab-assignments`)
      .set(auth('admin'))
      .send({ labUserId: USERS.lab.id });
    const list = await request(ctx.app).get('/api/v1/lab-assignments').set(auth('lab'));
    return { ...ctx, assignmentId: list.body.data[0].id as string, list };
  }

  it('shows the lab its assigned cases with instrument details', async () => {
    const { list } = await labCase();
    expect(list.status).toBe(200);
    expect(list.body.data[0]).toMatchObject({ status: 'ASSIGNED', instrument: { serialNumber: 'ET-2026-00417' }, report: null });
  });

  it('lets the lab see the case it is assigned to', async () => {
    const { app, applicationId } = await labCase();
    expect((await request(app).get(`/api/v1/applications/${applicationId}`).set(auth('lab'))).status).toBe(200);
  });

  it('accepts one report and then locks it', async () => {
    const { app, assignmentId } = await labCase();
    const body = {
      findings: 'Repeatability and eccentricity tests within MPE at 10 kg and 30 kg.',
      result: 'PASS',
      measurements: { 'repeatability 30kg': '2 g', eccentricity: '3 g' },
    };
    const res = await request(app).post(`/api/v1/lab-assignments/${assignmentId}/report`).set(auth('lab')).send(body);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'REPORTED', report: { result: 'PASS' } });
    const again = await request(app).post(`/api/v1/lab-assignments/${assignmentId}/report`).set(auth('lab')).send(body);
    expect(again.status).toBe(409);
  });

  it('validates the report', async () => {
    const { app, assignmentId } = await labCase();
    const res = await request(app)
      .post(`/api/v1/lab-assignments/${assignmentId}/report`)
      .set(auth('lab'))
      .send({ findings: 'ok', result: 'MAYBE', measurements: { '<b>': 'x' } });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d: { path: string }) => d.path).sort()).toEqual(['findings', 'measurements.<b>', 'result']);
  });

  it('keeps lab cases away from merchants and officers', async () => {
    const { app, assignmentId } = await labCase();
    expect((await request(app).get('/api/v1/lab-assignments').set(auth('merchant'))).status).toBe(403);
    expect((await request(app).get('/api/v1/lab-assignments').set(auth('officer'))).status).toBe(403);
    expect((await request(app).post(`/api/v1/lab-assignments/${assignmentId}/report`).set(auth('admin')).send({})).status).toBe(403);
  });
});

describe('reference data', () => {
  it('serves the inspection form definition', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/reference/inspection-form').set(auth('officer'));
    expect(res.status).toBe(200);
    expect(res.body.data.checklist).toHaveLength(CHECKLIST_KEYS.length);
    expect(res.body.data.photos.types).toEqual(['image/jpeg', 'image/png', 'image/webp']);
  });
});
