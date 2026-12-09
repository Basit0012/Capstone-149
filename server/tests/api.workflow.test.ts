import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildTestApp, JUR, tokenFor, USERS } from './helpers/fakes.js';

type Key = Parameters<typeof tokenFor>[0];
const auth = (key: Key) => ({ Authorization: `Bearer ${tokenFor(key)}` });

const scale = {
  instrumentType: 'weighing_scale',
  manufacturer: 'Essae Teraoka',
  model: 'DS-852',
  serialNumber: 'ET-2026-00417',
  capacity: '30 kg',
  location: 'Shop 14, Model Town Market, Jalandhar',
  jurisdictionId: JUR,
};

async function setup() {
  const ctx = buildTestApp();
  const reg = await request(ctx.app).post('/api/v1/instruments').set(auth('merchant')).send(scale);
  expect(reg.status).toBe(201);
  return { ...ctx, instrumentId: reg.body.data.id as string };
}

async function withApplication() {
  const ctx = await setup();
  const res = await request(ctx.app)
    .post('/api/v1/applications')
    .set(auth('merchant'))
    .send({ instrumentId: ctx.instrumentId, verificationType: 'initial' });
  expect(res.status).toBe(201);
  return { ...ctx, applicationId: res.body.data.id as string };
}

describe('instrument registration', () => {
  it('registers an instrument for the caller and passes their token for RLS reads', async () => {
    const { app, workflow } = buildTestApp();
    const res = await request(app).post('/api/v1/instruments').set(auth('merchant')).send(scale);
    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`/api/v1/instruments/${res.body.data.id}`);
    expect(res.body.data).toMatchObject({ ownerId: USERS.merchant.id, status: 'registered', accuracyClass: 'Class III' });
    expect(res.body.data.allowedActions).toEqual(['edit', 'applyForVerification']);
    expect(workflow.viewers.at(-1)).toMatchObject({ userId: USERS.merchant.id, accessToken: tokenFor('merchant') });
  });

  it.each(['admin', 'officer', 'lab'] as const)('does not let %s register instruments', async (role) => {
    const { app } = buildTestApp();
    const res = await request(app).post('/api/v1/instruments').set(auth(role)).send(scale);
    expect(res.status).toBe(403);
  });

  it('refuses an owner supplied in the body', async () => {
    const { app } = buildTestApp();
    const res = await request(app)
      .post('/api/v1/instruments')
      .set(auth('merchant'))
      .send({ ...scale, ownerId: USERS.merchant2.id });
    expect(res.status).toBe(400);
  });

  it('reports every invalid field', async () => {
    const { app } = buildTestApp();
    const res = await request(app)
      .post('/api/v1/instruments')
      .set(auth('merchant'))
      .send({ instrumentType: 'kettle', manufacturer: '  ', serialNumber: 'AB<script>', jurisdictionId: 'x' });
    expect(res.status).toBe(400);
    const paths = res.body.error.details.map((d: { path: string }) => d.path).sort();
    expect(paths).toEqual(['capacity', 'instrumentType', 'jurisdictionId', 'location', 'manufacturer', 'model', 'serialNumber']);
  });

  it('returns 409 for a duplicate manufacturer + serial', async () => {
    const { app } = await setup();
    const res = await request(app)
      .post('/api/v1/instruments')
      .set(auth('merchant2'))
      .send({ ...scale, manufacturer: 'essae teraoka', serialNumber: 'et-2026-00417' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });
});

describe('instrument access and editing', () => {
  it('hides other merchants’ instruments (404, not 403)', async () => {
    const { app, instrumentId } = await setup();
    const res = await request(app).get(`/api/v1/instruments/${instrumentId}`).set(auth('merchant2'));
    expect(res.status).toBe(404);
    const list = await request(app).get('/api/v1/instruments').set(auth('merchant2'));
    expect(list.body.data).toEqual([]);
  });

  it('shows an instrument to the officer assigned to its case only', async () => {
    const { app, instrumentId, applicationId, workflow } = await withApplication();
    const before = await request(app).get(`/api/v1/instruments/${instrumentId}`).set(auth('officer'));
    expect(before.status).toBe(404);
    workflow.setApplication(applicationId, { status: 'ASSIGNED', assignedOfficerId: USERS.officer.id });
    const after = await request(app).get(`/api/v1/instruments/${instrumentId}`).set(auth('officer'));
    expect(after.status).toBe(200);
    expect(after.body.data.allowedActions).toEqual([]);
  });

  it('validates list parameters', async () => {
    const { app } = buildTestApp();
    expect((await request(app).get('/api/v1/instruments?status=broken').set(auth('merchant'))).status).toBe(400);
    expect((await request(app).get('/api/v1/instruments?sort=random').set(auth('merchant'))).status).toBe(400);
    expect((await request(app).get('/api/v1/instruments?pageSize=101').set(auth('merchant'))).status).toBe(400);
    const ok = await request(app).get('/api/v1/instruments?q=ET-2026&sort=serial&page=1&pageSize=5').set(auth('merchant'));
    expect(ok.status).toBe(200);
    expect(ok.body.page).toEqual({ page: 1, pageSize: 5, total: 0 });
  });

  it('lets the owner correct details before verification', async () => {
    const { app, instrumentId } = await setup();
    const res = await request(app)
      .patch(`/api/v1/instruments/${instrumentId}`)
      .set(auth('merchant'))
      .send({ location: 'Shop 15, Model Town Market' });
    expect(res.status).toBe(200);
    expect(res.body.data.location).toBe('Shop 15, Model Town Market');
    expect(res.body.data.accuracyClass).toBe('Class III');
  });

  it('does not reset fields that were not sent', async () => {
    const { app, instrumentId } = await setup();
    await request(app).patch(`/api/v1/instruments/${instrumentId}`).set(auth('merchant')).send({ accuracyClass: 'Class II' });
    const res = await request(app).patch(`/api/v1/instruments/${instrumentId}`).set(auth('merchant')).send({ capacity: '35 kg' });
    expect(res.body.data).toMatchObject({ accuracyClass: 'Class II', capacity: '35 kg' });
  });

  it('rejects status or owner changes through the edit endpoint', async () => {
    const { app, instrumentId } = await setup();
    for (const body of [{ status: 'verified' }, { ownerId: USERS.merchant2.id }, {}]) {
      const res = await request(app).patch(`/api/v1/instruments/${instrumentId}`).set(auth('merchant')).send(body);
      expect(res.status).toBe(400);
    }
  });

  it('blocks edits by non-owners and while under verification', async () => {
    const { app, instrumentId } = await withApplication();
    const other = await request(app).patch(`/api/v1/instruments/${instrumentId}`).set(auth('merchant2')).send({ location: 'x' });
    expect(other.status).toBe(404);
    const owner = await request(app).patch(`/api/v1/instruments/${instrumentId}`).set(auth('merchant')).send({ location: 'x' });
    expect(owner.status).toBe(409);
    expect(owner.body.error.code).toBe('INVALID_STATE');
  });
});

describe('verification applications', () => {
  it('creates a SUBMITTED application with a reference number', async () => {
    const { app, instrumentId } = await setup();
    const res = await request(app)
      .post('/api/v1/applications')
      .set(auth('merchant'))
      .send({ instrumentId, verificationType: 'initial', notes: 'New shop, first verification' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'SUBMITTED', attemptNo: 1, allowedActions: [] });
    expect(res.body.data.applicationNumber).toMatch(/^APP-\d{4}-\d{6}$/);
  });

  it('never accepts a status from the client', async () => {
    const { app, instrumentId } = await setup();
    const res = await request(app)
      .post('/api/v1/applications')
      .set(auth('merchant'))
      .send({ instrumentId, verificationType: 'initial', status: 'APPROVED' });
    expect(res.status).toBe(400);
    const patch = await request(app).patch(`/api/v1/applications/${instrumentId}`).set(auth('admin')).send({ status: 'APPROVED' });
    expect(patch.status).toBe(404);
  });

  it.each(['admin', 'officer', 'lab'] as const)('does not let %s file applications', async (role) => {
    const { app, instrumentId } = await setup();
    const res = await request(app).post('/api/v1/applications').set(auth(role)).send({ instrumentId, verificationType: 'initial' });
    expect(res.status).toBe(403);
  });

  it('does not let a merchant apply for someone else’s instrument', async () => {
    const { app, instrumentId } = await setup();
    const res = await request(app)
      .post('/api/v1/applications')
      .set(auth('merchant2'))
      .send({ instrumentId, verificationType: 'initial' });
    expect(res.status).toBe(404);
  });

  it('allows only one open application per instrument', async () => {
    const { app, instrumentId } = await withApplication();
    const res = await request(app).post('/api/v1/applications').set(auth('merchant')).send({ instrumentId, verificationType: 'periodic' });
    expect(res.status).toBe(409);
  });

  it('scopes application lists and details by role', async () => {
    const { app, applicationId } = await withApplication();
    expect((await request(app).get('/api/v1/applications').set(auth('merchant'))).body.page.total).toBe(1);
    expect((await request(app).get('/api/v1/applications').set(auth('merchant2'))).body.page.total).toBe(0);
    expect((await request(app).get('/api/v1/applications').set(auth('officer'))).body.page.total).toBe(0);
    expect((await request(app).get('/api/v1/applications').set(auth('admin'))).body.page.total).toBe(1);
    expect((await request(app).get(`/api/v1/applications/${applicationId}`).set(auth('merchant2'))).status).toBe(404);
  });

  it('parses status filters and rejects unknown statuses', async () => {
    const { app } = await withApplication();
    const ok = await request(app).get('/api/v1/applications?status=submitted,assigned&unassigned=true').set(auth('admin'));
    expect(ok.status).toBe(200);
    expect(ok.body.page.total).toBe(1);
    const bad = await request(app).get('/api/v1/applications?status=SUBMITTED,DONE').set(auth('admin'));
    expect(bad.status).toBe(400);
    const flag = await request(app).get('/api/v1/applications?unassigned=yes').set(auth('admin'));
    expect(flag.status).toBe(400);
  });

  it('shows the admin what to do next', async () => {
    const { app, applicationId } = await withApplication();
    const res = await request(app).get(`/api/v1/applications/${applicationId}`).set(auth('admin'));
    expect(res.body.data.allowedActions).toEqual(['assignOfficer']);
  });
});

describe('resubmission after rejection', () => {
  it('lets the applicant resubmit a rejected case with correction notes', async () => {
    const { app, applicationId, workflow } = await withApplication();
    workflow.setApplication(applicationId, {
      status: 'REJECTED',
      assignedOfficerId: USERS.officer.id,
      decisionReason: 'Zero error outside MPE',
    });

    const view = await request(app).get(`/api/v1/applications/${applicationId}`).set(auth('merchant'));
    expect(view.body.data.decisionReason).toBe('Zero error outside MPE');
    expect(view.body.data.allowedActions).toEqual(['resubmit']);

    const res = await request(app)
      .post(`/api/v1/applications/${applicationId}/resubmit`)
      .set(auth('merchant'))
      .send({ notes: 'Load cell replaced and recalibrated by service centre' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'SUBMITTED', attemptNo: 2, assignedOfficerId: null });
  });

  it('requires correction notes', async () => {
    const { app, applicationId } = await withApplication();
    const res = await request(app).post(`/api/v1/applications/${applicationId}/resubmit`).set(auth('merchant')).send({});
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('notes');
  });

  it('refuses to resubmit an application that is not rejected', async () => {
    const { app, applicationId } = await withApplication();
    const res = await request(app)
      .post(`/api/v1/applications/${applicationId}/resubmit`)
      .set(auth('merchant'))
      .send({ notes: 'Trying to skip the queue' });
    expect(res.status).toBe(409);
  });

  it('does not let another merchant resubmit', async () => {
    const { app, applicationId, workflow } = await withApplication();
    workflow.setApplication(applicationId, { status: 'REJECTED', assignedOfficerId: USERS.officer.id, decisionReason: 'x' });
    const res = await request(app)
      .post(`/api/v1/applications/${applicationId}/resubmit`)
      .set(auth('merchant2'))
      .send({ notes: 'Not my application' });
    expect(res.status).toBe(404);
  });
});
