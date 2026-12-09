import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { todayInAppZone } from '../src/domain/certificate.js';
import { USERS } from './helpers/fakes.js';
import { approvedCase, auth, registerInstrument } from './helpers/cases.js';

const plusDays = (n: number) => new Date(Date.parse(`${todayInAppZone()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** An issued certificate whose expiry is moved to `daysLeft` from today. */
async function expiringCertificate(daysLeft: number) {
  const c = await approvedCase();
  const res = await request(c.app).post(`/api/v1/applications/${c.id}/certificate`).set(auth('approver'));
  c.workflow.certificateStore.get(res.body.data.id)!.expiryDate = plusDays(daysLeft);
  return { ...c, cert: res.body.data };
}

const sweep = (app: Parameters<typeof request>[0]) =>
  request(app).post('/api/v1/admin/jobs/expiry-sweep/run').set(auth('admin'));

describe('expiry reminders', () => {
  it('creates one reminder per milestone, idempotently', async () => {
    const { app } = await expiringCertificate(20);
    const first = await sweep(app);
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({ name: 'expiry-sweep', result: { reminders_created: 1 } });
    expect((await sweep(app)).body.data.result.reminders_created).toBe(0);
  });

  it('shows merchants their reminders with the next step', async () => {
    const { app, cert } = await expiringCertificate(20);
    await sweep(app);
    const res = await request(app).get('/api/v1/reminders').set(auth('merchant'));
    expect(res.status).toBe(200);
    expect(res.body.unreadCount).toBe(1);
    expect(res.body.data[0]).toMatchObject({
      type: 'DAY_30',
      readAt: null,
      resolved: false,
      action: 'applyForReverification',
      certificate: { id: cert.id, certificateNumber: cert.certificateNumber, status: 'EXPIRING_SOON' },
    });
    expect((await request(app).get('/api/v1/reminders').set(auth('merchant2'))).body).toMatchObject({ data: [], unreadCount: 0 });
  });

  it('marks reminders as read', async () => {
    const { app } = await expiringCertificate(10);
    await sweep(app);
    const list = await request(app).get('/api/v1/reminders?unread=true').set(auth('merchant'));
    const id = list.body.data[0].id;
    const read = await request(app).post('/api/v1/reminders/read').set(auth('merchant')).send({ ids: [id] });
    expect(read.body.data).toEqual({ updated: 1, unreadCount: 0 });
    expect((await request(app).post('/api/v1/reminders/read').set(auth('merchant')).send({})).body.data).toEqual({
      updated: 0,
      unreadCount: 0,
    });
    expect((await request(app).get('/api/v1/reminders?unread=true').set(auth('merchant'))).body.data).toEqual([]);
  });

  it('does not let one merchant mark another\u2019s reminders', async () => {
    const { app } = await expiringCertificate(10);
    await sweep(app);
    const id = (await request(app).get('/api/v1/reminders').set(auth('merchant'))).body.data[0].id;
    const res = await request(app).post('/api/v1/reminders/read').set(auth('merchant2')).send({ ids: [id] });
    expect(res.body.data.updated).toBe(0);
    expect((await request(app).get('/api/v1/reminders').set(auth('merchant'))).body.unreadCount).toBe(1);
  });

  it('marks a reminder resolved once its certificate is revoked', async () => {
    const { app, cert } = await expiringCertificate(5);
    await sweep(app);
    await request(app).post(`/api/v1/certificates/${cert.id}/revoke`).set(auth('admin')).send({ reason: 'Seal tampered at site' });
    const res = await request(app).get('/api/v1/reminders').set(auth('merchant'));
    expect(res.body.data[0]).toMatchObject({ type: 'DAY_15', resolved: true, action: null, certificate: { status: 'REVOKED' } });
  });

  it('validates and restricts reminder endpoints', async () => {
    const { app } = await expiringCertificate(10);
    for (const body of [{ ids: ['nope'] }, { ids: [] }, { ids: Array.from({ length: 101 }, () => crypto.randomUUID()) }, { all: true }]) {
      expect((await request(app).post('/api/v1/reminders/read').set(auth('merchant')).send(body)).status, JSON.stringify(body).slice(0, 40)).toBe(400);
    }
    expect((await request(app).get('/api/v1/reminders?unread=yes').set(auth('merchant'))).status).toBe(400);
    expect((await request(app).get('/api/v1/reminders').set(auth('officer'))).status).toBe(403);
    expect((await request(app).get('/api/v1/reminders').set(auth('admin'))).status).toBe(200);
    expect((await request(app).post('/api/v1/reminders/read').set(auth('admin')).send({})).status).toBe(403);
  });
});

describe('admin jobs', () => {
  it('lists both jobs with their last run', async () => {
    const { app } = await expiringCertificate(20);
    await sweep(app);
    const res = await request(app).get('/api/v1/admin/jobs').set(auth('admin'));
    expect(res.status).toBe(200);
    expect(res.body.data.map((j: { name: string }) => j.name)).toEqual(['expiry-sweep', 'upload-cleanup']);
    expect(res.body.data[0]).toMatchObject({ runsLast7Days: 1, running: false, lastResult: { reminders_created: 1 } });
    expect(res.body.data[1].lastRunAt).toBeNull();
  });

  it('is admin-only and rejects unknown jobs', async () => {
    const { app } = await expiringCertificate(20);
    for (const who of ['merchant', 'officer', 'approver'] as const) {
      expect((await request(app).get('/api/v1/admin/jobs').set(auth(who))).status).toBe(403);
      expect((await request(app).post('/api/v1/admin/jobs/expiry-sweep/run').set(auth(who))).status).toBe(403);
    }
    expect((await request(app).post('/api/v1/admin/jobs/drop-tables/run').set(auth('admin'))).status).toBe(400);
  });

  it('cleans up photos that were uploaded but never attached', async () => {
    const c = await approvedCase();
    // A second case still in inspection, with one attached and one abandoned upload.
    const instrumentId = await registerInstrument(c, 'ET-2026-00999');
    const created = await request(c.app).post('/api/v1/applications').set(auth('merchant')).send({ instrumentId, verificationType: 'initial' });
    const appId = created.body.data.id;
    await request(c.app).post(`/api/v1/applications/${appId}/assign`).set(auth('admin')).send({ officerId: USERS.officer.id });
    const prep = await request(c.app)
      .post(`/api/v1/applications/${appId}/inspection/photo-uploads`)
      .set(auth('officer'))
      .send({ contentType: 'image/png', sizeBytes: 12 });
    expect(prep.status).toBe(201);
    const abandoned = prep.body.data.path as string;
    expect(c.workflow.uploadIntents.has(abandoned)).toBe(true);

    // Not yet stale: nothing removed.
    let run = await request(c.app).post('/api/v1/admin/jobs/upload-cleanup/run').set(auth('admin'));
    expect(run.body.data.result).toMatchObject({ filesRemoved: 0 });

    for (const i of c.workflow.uploadIntents.values()) i.createdAt -= 25 * 3_600_000;
    run = await request(c.app).post('/api/v1/admin/jobs/upload-cleanup/run').set(auth('admin'));
    // The earlier case's attached photo is kept; only the abandoned upload goes.
    expect(run.body.data.result).toMatchObject({ filesRemoved: 1, intentsCleared: 1 });
    expect(c.workflow.removedObjects).toEqual([abandoned]);
    expect(c.workflow.uploadIntents.has(abandoned)).toBe(false);
  });
});
