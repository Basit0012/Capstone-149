import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildTestApp, USERS } from './helpers/fakes.js';
import { auth, inspectedCase } from './helpers/cases.js';

describe('decision review', () => {
  it('gives an approver the whole case on one screen', async () => {
    const { app, id } = await inspectedCase();
    const res = await request(app).get(`/api/v1/applications/${id}/review`).set(auth('approver'));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      application: { id, status: 'INSPECTED' },
      inspection: { inspection: { status: 'SUBMITTED', result: 'PASS' }, canEdit: false },
      labs: [],
      approveBlockers: [],
      canReject: true,
      canDecide: true,
    });
    expect(res.body.data.inspection.photos[0].url).toMatch(/^https:/);
  });

  it('lists pending laboratory findings as blockers', async () => {
    const { app, id } = await inspectedCase({ lab: true });
    const res = await request(app).get(`/api/v1/applications/${id}/review`).set(auth('approver'));
    expect(res.body.data.approveBlockers).toEqual(['Waiting for findings from Accredited Lab']);
    expect(res.body.data.labs[0].lab.fullName).toBe('lab user');
  });

  it('is closed to merchants, labs and officers without approval authority', async () => {
    const { app, id } = await inspectedCase();
    for (const who of ['merchant', 'lab', 'officer2'] as const) {
      expect((await request(app).get(`/api/v1/applications/${id}/review`).set(auth(who))).status).toBe(403);
    }
  });

  it('hides cases outside an officer approver\u2019s jurisdiction', async () => {
    const { app, id } = await inspectedCase();
    expect((await request(app).get(`/api/v1/applications/${id}/review`).set(auth('approverOther'))).status).toBe(404);
    const decide = await request(app).post(`/api/v1/applications/${id}/decision`).set(auth('approverOther')).send({ decision: 'APPROVED' });
    expect(decide.status).toBe(404);
  });
});

describe('decisions', () => {
  it('approves a ready case and records who decided', async () => {
    const { app, id } = await inspectedCase();
    const res = await request(app).post(`/api/v1/applications/${id}/decision`).set(auth('approver')).send({ decision: 'APPROVED' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'APPROVED', decidedBy: { id: USERS.approver.id }, decisionReason: null });
    const again = await request(app).post(`/api/v1/applications/${id}/decision`).set(auth('approver')).send({ decision: 'REJECTED', reason: 'Changed my mind entirely' });
    expect(again.status).toBe(409);
  });

  it('rejects with a reason the merchant can read', async () => {
    const { app, id } = await inspectedCase({ result: 'FAIL' });
    const res = await request(app)
      .post(`/api/v1/applications/${id}/decision`)
      .set(auth('admin'))
      .send({ decision: 'REJECTED', reason: 'Repeatability outside MPE at 30 kg; service and resubmit.' });
    expect(res.status).toBe(200);
    const merchant = await request(app).get(`/api/v1/applications/${id}`).set(auth('merchant'));
    expect(merchant.body.data).toMatchObject({ status: 'REJECTED', decisionReason: 'Repeatability outside MPE at 30 kg; service and resubmit.' });
    expect(merchant.body.data.allowedActions).toEqual(['resubmit']);
  });

  it('requires a meaningful reason to reject', async () => {
    const { app, id } = await inspectedCase();
    for (const body of [{ decision: 'REJECTED' }, { decision: 'REJECTED', reason: '  no  ' }]) {
      const res = await request(app).post(`/api/v1/applications/${id}/decision`).set(auth('approver')).send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.details[0].path).toBe('reason');
    }
  });

  it('validates the decision value and rejects unknown fields', async () => {
    const { app, id } = await inspectedCase();
    for (const body of [{ decision: 'CERTIFICATE_ISSUED' }, { decision: 'APPROVED', status: 'APPROVED' }, {}]) {
      expect((await request(app).post(`/api/v1/applications/${id}/decision`).set(auth('approver')).send(body)).status).toBe(400);
    }
  });

  it('refuses approval of a FAIL inspection with the reason', async () => {
    const { app, id } = await inspectedCase({ result: 'FAIL' });
    const res = await request(app).post(`/api/v1/applications/${id}/decision`).set(auth('approver')).send({ decision: 'APPROVED' });
    expect(res.status).toBe(409);
    expect(res.body.error.details).toEqual([{ path: 'decision', message: 'The inspection result is FAIL' }]);
  });

  it('refuses approval until laboratory findings arrive, then allows it', async () => {
    const { app, id } = await inspectedCase({ lab: true });
    const early = await request(app).post(`/api/v1/applications/${id}/decision`).set(auth('approver')).send({ decision: 'APPROVED' });
    expect(early.status).toBe(409);
    const la = (await request(app).get('/api/v1/lab-assignments').set(auth('lab'))).body.data[0].id;
    await request(app)
      .post(`/api/v1/lab-assignments/${la}/report`)
      .set(auth('lab'))
      .send({ findings: 'All load points within MPE.', result: 'PASS' });
    const ok = await request(app).post(`/api/v1/applications/${id}/decision`).set(auth('approver')).send({ decision: 'APPROVED' });
    expect(ok.status).toBe(200);
  });

  it('never lets the inspecting officer decide their own case', async () => {
    const { app, id } = await inspectedCase({ officer: 'approver' });
    const review = await request(app).get(`/api/v1/applications/${id}/review`).set(auth('approver'));
    expect(review.body.data.canDecide).toBe(false);
    const res = await request(app).post(`/api/v1/applications/${id}/decision`).set(auth('approver')).send({ decision: 'APPROVED' });
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/own case/);
  });

  it('requires approval authority even for admins', async () => {
    const { app, id } = await inspectedCase();
    const res = await request(app).post(`/api/v1/applications/${id}/decision`).set(auth('adminNoApproval')).send({ decision: 'APPROVED' });
    expect(res.status).toBe(403);
    const plain = await request(app).post(`/api/v1/applications/${id}/decision`).set(auth('officer2')).send({ decision: 'APPROVED' });
    expect(plain.status).toBe(403);
  });

  it('takes the decider from the token, not the body', async () => {
    const ctx = await inspectedCase();
    await request(ctx.app).post(`/api/v1/applications/${ctx.id}/decision`).set(auth('approver')).send({ decision: 'APPROVED' });
    expect(ctx.workflow.auditLog.at(-1)?.actor?.id).toBe(USERS.approver.id);
  });
});

describe('audit', () => {
  it('lets admins search the audit log', async () => {
    const { app, id } = await inspectedCase();
    await request(app).post(`/api/v1/applications/${id}/decision`).set(auth('approver')).send({ decision: 'APPROVED' });
    const res = await request(app).get('/api/v1/admin/audit-logs?action=application.&entityId=' + id).set(auth('admin'));
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ action: 'application.approved', actor: { id: USERS.approver.id, role: 'officer' } });
    expect(res.body.page).toMatchObject({ page: 1, total: 1 });
  });

  it('validates audit filters', async () => {
    const { app } = buildTestApp();
    for (const q of ['from=2026-13-01', 'entityType=secrets', 'action=DROP%20TABLE', 'from=2026-12-09&to=2026-12-01', 'pageSize=500', 'extra=1']) {
      expect((await request(app).get(`/api/v1/admin/audit-logs?${q}`).set(auth('admin'))).status, q).toBe(400);
    }
  });

  it('returns a case audit trail to admins only', async () => {
    const { app, id } = await inspectedCase();
    await request(app).post(`/api/v1/applications/${id}/decision`).set(auth('approver')).send({ decision: 'APPROVED' });
    const res = await request(app).get(`/api/v1/applications/${id}/audit`).set(auth('admin'));
    expect(res.status).toBe(200);
    expect(res.body.data.map((e: { action: string }) => e.action)).toContain('application.approved');
    for (const who of ['merchant', 'approver', 'officer'] as const) {
      expect((await request(app).get(`/api/v1/applications/${id}/audit`).set(auth(who))).status).toBe(403);
      expect((await request(app).get('/api/v1/admin/audit-logs').set(auth(who))).status).toBe(403);
    }
  });
});
