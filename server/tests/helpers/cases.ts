import request from 'supertest';
import { expect } from 'vitest';
import { CHECKLIST_KEYS } from '../../src/domain/inspection.js';
import { buildTestApp, JUR, tokenFor, USERS } from './fakes.js';

export type Key = Parameters<typeof tokenFor>[0];
export const auth = (key: Key) => ({ Authorization: `Bearer ${tokenFor(key)}` });
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

type Ctx = ReturnType<typeof buildTestApp>;
type Opts = { officer?: Key; result?: 'PASS' | 'FAIL'; lab?: boolean; verificationType?: string };

export async function registerInstrument(ctx: Ctx, serialNumber = 'ET-2026-00417'): Promise<string> {
  const reg = await request(ctx.app).post('/api/v1/instruments').set(auth('merchant')).send({
    instrumentType: 'weighing_scale',
    manufacturer: 'Essae Teraoka',
    model: 'DS-852',
    serialNumber,
    capacity: '30 kg',
    location: 'Shop 14, Model Town Market',
    jurisdictionId: JUR,
  });
  return reg.body.data.id as string;
}

/** Applies for verification and drives the case to INSPECTED through the API. */
export async function driveToInspected(ctx: Ctx, instrumentId: string, opts: Opts = {}): Promise<string> {
  const officer = opts.officer ?? 'officer';
  const created = await request(ctx.app)
    .post('/api/v1/applications')
    .set(auth('merchant'))
    .send({ instrumentId, verificationType: opts.verificationType ?? 'initial' });
  const id = created.body.data.id as string;
  await request(ctx.app).post(`/api/v1/applications/${id}/assign`).set(auth('admin')).send({ officerId: USERS[officer].id });
  if (opts.lab) {
    await request(ctx.app).post(`/api/v1/applications/${id}/lab-assignments`).set(auth('admin')).send({ labUserId: USERS.lab.id });
  }
  const result = opts.result ?? 'PASS';
  await request(ctx.app)
    .put(`/api/v1/applications/${id}/inspection`)
    .set(auth(officer))
    .send({
      inspectionDate: new Date().toISOString().slice(0, 10),
      result,
      remarks: result === 'FAIL' ? 'Repeatability spread exceeds MPE' : '',
      checklist: Object.fromEntries(CHECKLIST_KEYS.map((k) => [k, result === 'FAIL' && k === 'repeatability' ? 'fail' : 'pass'])),
      observations: { referenceStandards: 'F1 set #4471', mpeApplied: '±5 g' },
    });
  const prep = await request(ctx.app)
    .post(`/api/v1/applications/${id}/inspection/photo-uploads`)
    .set(auth(officer))
    .send({ contentType: 'image/png', sizeBytes: PNG.length });
  ctx.workflow.putObject(prep.body.data.path, PNG);
  await request(ctx.app).post(`/api/v1/applications/${id}/inspection/photos`).set(auth(officer)).send({ path: prep.body.data.path });
  const submitted = await request(ctx.app).post(`/api/v1/applications/${id}/inspection/submit`).set(auth(officer));
  expect(submitted.body.data?.application?.status).toBe('INSPECTED');
  return id;
}

export async function inspectedCase(opts: Opts = {}) {
  const ctx = buildTestApp();
  const instrumentId = await registerInstrument(ctx);
  const id = await driveToInspected(ctx, instrumentId, opts);
  return { ...ctx, id, instrumentId };
}

export async function approvedCase(opts: Opts = {}) {
  const c = await inspectedCase(opts);
  const res = await request(c.app).post(`/api/v1/applications/${c.id}/decision`).set(auth('admin')).send({ decision: 'APPROVED' });
  expect(res.status).toBe(200);
  return c;
}
