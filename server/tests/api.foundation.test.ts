import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildTestApp, JUR, tokenFor, USERS } from './helpers/fakes.js';

const auth = (key: Parameters<typeof tokenFor>[0]) => ({ Authorization: `Bearer ${tokenFor(key)}` });

describe('health', () => {
  it('reports liveness without authentication', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ok');
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('returns 503 when the database is unreachable', async () => {
    const { app } = buildTestApp({ health: { database: async () => false } });
    const res = await request(app).get('/api/v1/health/ready');
    expect(res.status).toBe(503);
    expect(res.body.data.checks.database).toBe(false);
  });
});

describe('authentication', () => {
  it('rejects requests without a bearer token', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/me');
    expect(res.status).toBe(401);
    expect(res.body.error).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('rejects invalid or expired tokens', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/me').set('Authorization', 'Bearer not-a-real-token');
    expect(res.status).toBe(401);
  });

  it('blocks suspended accounts', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/me').set(auth('suspended'));
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/suspended/);
  });

  it('returns the caller profile derived from the token', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/me').set(auth('merchant'));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: USERS.merchant.id, role: 'merchant' });
  });
});

describe('self profile update', () => {
  it('updates allowed fields only', async () => {
    const { app, calls } = buildTestApp();
    const res = await request(app).patch('/api/v1/me').set(auth('merchant')).send({ fullName: 'Asha Traders', phone: '+91 98765 43210' });
    expect(res.status).toBe(200);
    expect(calls.updateSelf[0]).toEqual({ id: USERS.merchant.id, patch: { fullName: 'Asha Traders', phone: '+91 98765 43210' } });
  });

  it('rejects attempts to set role or approval through the profile endpoint', async () => {
    const { app, calls } = buildTestApp();
    const res = await request(app).patch('/api/v1/me').set(auth('merchant')).send({ role: 'admin', canApprove: true });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(calls.updateSelf).toHaveLength(0);
  });

  it('returns field-level validation details', async () => {
    const { app } = buildTestApp();
    const res = await request(app).patch('/api/v1/me').set(auth('merchant')).send({ phone: 'call me' });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([{ path: 'phone', message: 'Enter a valid phone number' }]);
  });

  it('rejects malformed JSON with a structured error', async () => {
    const { app } = buildTestApp();
    const res = await request(app)
      .patch('/api/v1/me')
      .set(auth('merchant'))
      .set('Content-Type', 'application/json')
      .send('{"fullName":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects oversized bodies', async () => {
    const { app } = buildTestApp();
    const res = await request(app).patch('/api/v1/me').set(auth('merchant')).send({ organization: 'x'.repeat(200_000) });
    expect(res.status).toBe(413);
  });
});

describe('admin user administration (RBAC)', () => {
  it.each(['merchant', 'officer'] as const)('denies %s access to user administration', async (role) => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/admin/users').set(auth(role));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('lists users with pagination for admins', async () => {
    const { app, calls } = buildTestApp();
    const res = await request(app).get('/api/v1/admin/users?role=officer&page=1&pageSize=10').set(auth('admin'));
    expect(res.status).toBe(200);
    expect(res.body.page).toMatchObject({ page: 1, pageSize: 10 });
    expect(calls.list[0]).toMatchObject({ role: 'officer', page: 1, pageSize: 10 });
  });

  it('caps page size', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/admin/users?pageSize=5000').set(auth('admin'));
    expect(res.status).toBe(400);
  });

  it('uses the token identity as the actor, ignoring any actor in the body', async () => {
    const { app, calls } = buildTestApp();
    const res = await request(app)
      .patch(`/api/v1/admin/users/${USERS.officer.id}/access`)
      .set(auth('admin'))
      .send({ role: 'officer', canApprove: true, jurisdictionId: JUR, accountStatus: 'active' });
    expect(res.status).toBe(200);
    expect(calls.updateAccess[0]?.actorId).toBe(USERS.admin.id);

    const spoof = await request(app)
      .patch(`/api/v1/admin/users/${USERS.officer.id}/access`)
      .set(auth('admin'))
      .send({ role: 'officer', canApprove: true, jurisdictionId: JUR, accountStatus: 'active', actorId: USERS.merchant.id });
    expect(spoof.status).toBe(400);
  });

  it('prevents admins from changing their own access', async () => {
    const { app, calls } = buildTestApp();
    const res = await request(app)
      .patch(`/api/v1/admin/users/${USERS.admin.id}/access`)
      .set(auth('admin'))
      .send({ role: 'merchant', canApprove: false, jurisdictionId: null, accountStatus: 'active' });
    expect(res.status).toBe(403);
    expect(calls.updateAccess).toHaveLength(0);
  });

  it('rejects approval authority for merchants and labs', async () => {
    const { app } = buildTestApp();
    const res = await request(app)
      .patch(`/api/v1/admin/users/${USERS.merchant.id}/access`)
      .set(auth('admin'))
      .send({ role: 'lab', canApprove: true, jurisdictionId: JUR, accountStatus: 'active' });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('canApprove');
  });

  it('invites staff with a validated jurisdiction', async () => {
    const { app, calls } = buildTestApp();
    const res = await request(app)
      .post('/api/v1/admin/users')
      .set(auth('admin'))
      .send({ email: 'New.Officer@Example.com ', fullName: 'Ravi Kumar', role: 'officer', jurisdictionId: JUR });
    expect(res.status).toBe(201);
    expect(calls.inviteStaff[0]?.invite).toMatchObject({
      email: 'new.officer@example.com',
      role: 'officer',
      canApprove: false,
      redirectTo: 'http://localhost:5173/auth/set-password',
    });
  });

  it('refuses to invite merchants or unknown jurisdictions', async () => {
    const { app } = buildTestApp();
    const merchant = await request(app)
      .post('/api/v1/admin/users')
      .set(auth('admin'))
      .send({ email: 'm@example.com', fullName: 'Shop Owner', role: 'merchant', jurisdictionId: JUR });
    expect(merchant.status).toBe(400);

    const badJur = await request(app)
      .post('/api/v1/admin/users')
      .set(auth('admin'))
      .send({ email: 'o@example.com', fullName: 'Officer', role: 'officer', jurisdictionId: '22222222-2222-4222-8222-222222222222' });
    expect(badJur.status).toBe(400);
  });

  it('rejects non-uuid identifiers', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/admin/users/123').set(auth('admin'));
    expect(res.status).toBe(400);
  });
});

describe('routing and errors', () => {
  it('returns a structured 404 for unknown routes', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('does not leak internal error messages', async () => {
    const { app } = buildTestApp({
      jurisdictions: {
        listActive: async () => {
          throw new Error('connection string postgres://secret@db');
        },
        exists: async () => true,
      },
    });
    const res = await request(app).get('/api/v1/jurisdictions').set(auth('merchant'));
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });

  it('only allows configured CORS origins', async () => {
    const { app } = buildTestApp();
    const ok = await request(app).get('/api/v1/health').set('Origin', 'http://localhost:5173');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const bad = await request(app).get('/api/v1/health').set('Origin', 'https://evil.example');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });
});
