// Database-level tests for the Supabase migrations, run against PGlite
// (in-process Postgres) with test-only stubs for auth/storage.
// Run: npm run test:db
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const read = (p) => fs.readFileSync(p, 'utf8');

const U = {
  merchant: '00000000-0000-4000-8000-000000000001',
  merchant2: '00000000-0000-4000-8000-000000000002',
  admin: '00000000-0000-4000-8000-000000000003',
  officer: '00000000-0000-4000-8000-000000000004',
  officerOther: '00000000-0000-4000-8000-000000000005',
  lab: '00000000-0000-4000-8000-000000000006',
  approverOfficer: '00000000-0000-4000-8000-000000000007',
};
const SIG = 'A'.repeat(43);

let db;
let jalId;
let instrumentId;
let appId;

const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const rejects = (sql, params, pattern) =>
  assert.rejects(() => db.query(sql, params), pattern);

// Run a callback as a browser role with a given auth.uid().
async function asUser(role, uid, fn) {
  await db.exec(`set role ${role}`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  }
}

async function inspectAndSubmit(officerId, application, result = 'PASS', remarks = '') {
  const ins = await one(
    `select * from mv_save_inspection_draft($1, $2, current_date, '{}'::jsonb, '{"zero_error":"0 g"}'::jsonb, $3, $4)`,
    [officerId, application, remarks, result]
  );
  await db.query(
    `select mv_add_inspection_photo($1, $2, $3, 'image/jpeg', 2048, 'front panel')`,
    [officerId, ins.id, `${application}/${ins.id}/${crypto.randomUUID()}.jpg`]
  );
  return one(`select * from mv_submit_inspection($1, $2)`, [officerId, application]);
}

describe('MetriVerify Supabase migrations', () => {
  before(async () => {
    db = new PGlite();
    await db.exec(read(path.join(here, 'supabase-stubs.sql')));
    const migrations = fs.readdirSync(path.join(root, 'migrations')).filter((f) => f.endsWith('.sql')).sort();
    for (const file of migrations) {
      await db.exec(read(path.join(root, 'migrations', file)));
    }
    await db.exec(read(path.join(root, 'seed.sql')));
    await db.exec(read(path.join(root, 'seed.sql'))); // seed must be re-runnable

    jalId = (await one(`select id from jurisdictions where code = 'PB-JAL-C'`)).id;
    const ldhId = (await one(`select id from jurisdictions where code = 'PB-LDH'`)).id;

    for (const [name, id] of Object.entries(U)) {
      await db.query(
        `insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`,
        [id, `${name}@demo.metriverify.test`, JSON.stringify({ full_name: name, role: 'admin' })]
      );
    }
    // Role grants as the admin seed script would perform them.
    await db.query(`update profiles set role = 'admin', can_approve = true, jurisdiction_id = $2 where id = $1`, [U.admin, jalId]);
    await db.query(`update profiles set role = 'officer', jurisdiction_id = $2 where id = $1`, [U.officer, jalId]);
    await db.query(`update profiles set role = 'officer', jurisdiction_id = $2 where id = $1`, [U.officerOther, ldhId]);
    await db.query(`update profiles set role = 'officer', can_approve = true, jurisdiction_id = $2 where id = $1`, [U.approverOfficer, jalId]);
    await db.query(`update profiles set role = 'lab', jurisdiction_id = $2 where id = $1`, [U.lab, jalId]);

    instrumentId = (
      await one(
        `insert into instruments (owner_id, instrument_type, manufacturer, model, serial_number, capacity, location, jurisdiction_id)
         values ($1, 'weighing_scale', 'Essae Teraoka', 'DS-852', 'ET-2026-00417', '30 kg', 'Shop 14, Model Town Market', $2)
         returning id`,
        [U.merchant, jalId]
      )
    ).id;
  });

  after(async () => db?.close());

  it('creates merchant profiles for new auth users and ignores role metadata', async () => {
    const p = await one(`select role, can_approve from profiles where id = $1`, [U.merchant]);
    assert.equal(p.role, 'merchant');
    assert.equal(p.can_approve, false);
  });

  it('enforces per-manufacturer serial uniqueness and the approver-role constraint', async () => {
    await rejects(
      `insert into instruments (owner_id, instrument_type, manufacturer, model, serial_number, capacity, location, jurisdiction_id)
       values ($1, 'weighing_scale', ' essae teraoka ', 'X', 'et-2026-00417', '1 kg', 'x', $2)`,
      [U.merchant2, jalId],
      /duplicate key/
    );
    await rejects(`update profiles set can_approve = true where id = $1`, [U.merchant], /profiles_approver_role/);
  });

  it('runs the full workflow with rejection, resubmission, approval and issuance', async () => {
    // Merchant cannot apply for someone else's instrument.
    await rejects(`select mv_create_application($1, $2, 'initial')`, [U.merchant2, instrumentId], /Instrument not found/);

    const app = await one(`select * from mv_create_application($1, $2, 'initial', 'New shop scale')`, [U.merchant, instrumentId]);
    appId = app.id;
    assert.match(app.application_number, /^APP-\d{4}-\d{6}$/);
    assert.equal(app.status, 'SUBMITTED');

    // Only one open application per instrument.
    await rejects(`select mv_create_application($1, $2, 'initial')`, [U.merchant, instrumentId], /already open/);

    // Jurisdiction-checked assignment; only admins assign.
    await rejects(`select mv_assign_officer($1, $2, $3)`, [U.admin, appId, U.officerOther], /jurisdiction/);
    await rejects(`select mv_assign_officer($1, $2, $3)`, [U.officer, appId, U.officer], /not permitted/);
    await db.query(`select mv_assign_officer($1, $2, $3)`, [U.admin, appId, U.officer]);

    // Cannot decide before inspection; officer from another case cannot inspect.
    await rejects(`select mv_decide_application($1, $2, 'APPROVED')`, [U.admin, appId], /ASSIGNED status/);
    await rejects(`select mv_save_inspection_draft($1, $2)`, [U.officerOther, appId], /assigned cases/);

    // Submission needs result, date and a photo.
    await db.query(`select mv_save_inspection_draft($1, $2, current_date, '{}'::jsonb, '{}'::jsonb, '', 'PASS')`, [U.officer, appId]);
    await rejects(`select mv_submit_inspection($1, $2)`, [U.officer, appId], /photograph/);

    await rejects(
      `select mv_save_inspection_draft($1, $2, current_date + 3)`,
      [U.officer, appId],
      /future/
    );
    // FAIL needs remarks.
    await db.query(`select mv_save_inspection_draft($1, $2, current_date, '{}'::jsonb, '{}'::jsonb, '', 'FAIL')`, [U.officer, appId]);
    const draft = await one(`select id from inspections where application_id = $1`, [appId]);
    await rejects(
      `select mv_add_inspection_photo($1, $2, 'someone-else/path.jpg', 'image/jpeg', 100)`,
      [U.officer, draft.id],
      /does not belong/
    );
    await db.query(`select mv_add_inspection_photo($1, $2, $3, 'image/jpeg', 100)`, [U.officer, draft.id, `${appId}/${draft.id}/a.jpg`]);
    await rejects(`select mv_submit_inspection($1, $2)`, [U.officer, appId], /Remarks are required/);

    await inspectAndSubmit(U.officer, appId, 'FAIL', 'Zero error exceeds MPE; recalibrate load cell.');
    assert.equal((await one(`select status from applications where id = $1`, [appId])).status, 'INSPECTED');

    // Submitted inspections are frozen.
    await rejects(`update inspections set remarks = 'edited' where application_id = $1`, [appId], /read-only/);

    // Approval authority and separation of duties.
    await rejects(`select mv_decide_application($1, $2, 'REJECTED', 'x')`, [U.officer, appId], /approval authority/);
    await rejects(`select mv_decide_application($1, $2, 'APPROVED')`, [U.admin, appId], /PASS inspection/);
    await rejects(`select mv_decide_application($1, $2, 'REJECTED', '  ')`, [U.admin, appId], /reason is required/);
    await db.query(`select mv_decide_application($1, $2, 'REJECTED', 'Zero error outside MPE')`, [U.admin, appId]);

    // Certificate cannot be inserted for a non-approved application.
    const ins1 = await one(`select id from inspections where application_id = $1 and attempt_no = 1`, [appId]);
    await rejects(
      `insert into certificates (certificate_number, application_id, instrument_id, owner_id, inspection_id, signed_serial_number,
                                 issue_date, expiry_date, signature, key_id, issued_by)
       values ('MV-2026-999999', $1, $2, $3, $4, 'ET-2026-00417', current_date, current_date + 365, $5, 'k1', $6)`,
      [appId, instrumentId, U.merchant, ins1.id, SIG, U.admin],
      /APPROVED applications/
    );

    // Resubmission creates attempt 2 and keeps attempt 1 history.
    await rejects(`select mv_resubmit_application($1, $2)`, [U.merchant2, appId], /not found/);
    const re = await one(`select * from mv_resubmit_application($1, $2, 'Load cell replaced')`, [U.merchant, appId]);
    assert.equal(re.attempt_no, 2);
    assert.equal(re.assigned_officer_id, null);

    await db.query(`select mv_assign_officer($1, $2, $3)`, [U.admin, appId, U.officer]);
    await db.query(`select mv_assign_lab($1, $2, $3)`, [U.admin, appId, U.lab]);
    await inspectAndSubmit(U.officer, appId, 'PASS');

    // Lab report is required before approval.
    await rejects(`select mv_decide_application($1, $2, 'APPROVED')`, [U.admin, appId], /laborator/);
    const la = await one(`select id from lab_assignments where application_id = $1`, [appId]);
    await db.query(`select mv_submit_lab_report($1, $2, 'Repeatability within MPE across 5 loads', 'PASS')`, [U.lab, la.id]);

    // Delegated officer approver works, but not on own case.
    await db.query(`select mv_decide_application($1, $2, 'APPROVED')`, [U.approverOfficer, appId]);

    const certNo = (await one(`select mv_reserve_certificate_number() as n`)).n;
    assert.match(certNo, /^MV-\d{4}-\d{6}$/);
    const cert = await one(
      `select * from mv_issue_certificate($1, $2, $3, current_date, current_date + 365, $4, 'k1')`,
      [U.admin, appId, certNo, SIG]
    );
    assert.equal(cert.signed_serial_number, 'ET-2026-00417');
    assert.equal((await one(`select status from applications where id = $1`, [appId])).status, 'CERTIFICATE_ISSUED');
    assert.equal((await one(`select status from instruments where id = $1`, [instrumentId])).status, 'verified');

    const inspections = await one(`select count(*)::int as n from inspections where application_id = $1`, [appId]);
    assert.equal(inspections.n, 2);
    const history = (await db.query(
      `select from_status, to_status, attempt_no from application_status_history where application_id = $1 order by id`,
      [appId]
    )).rows.map((r) => `${r.attempt_no}:${r.from_status ?? '-'}>${r.to_status}`);
    assert.deepEqual(history, [
      '1:->SUBMITTED', '1:SUBMITTED>ASSIGNED', '1:ASSIGNED>INSPECTED', '1:INSPECTED>REJECTED',
      '2:REJECTED>SUBMITTED', '2:SUBMITTED>ASSIGNED', '2:ASSIGNED>INSPECTED', '2:INSPECTED>APPROVED',
      '2:APPROVED>CERTIFICATE_ISSUED',
    ]);
    const actions = (await db.query(
      `select action from audit_logs
       where entity_id in ($1, $2) or (entity_type = 'inspection' and after_state ->> 'application_id' = $1::text)
       order by id`,
      [appId, cert.id]
    )).rows.map((r) => r.action);
    assert.deepEqual(actions, [
      'application.submitted', 'application.assigned', 'inspection.submitted', 'application.rejected',
      'application.resubmitted', 'application.assigned', 'lab.assigned', 'inspection.submitted',
      'lab.report_submitted', 'application.approved', 'certificate.issued',
    ]);
  });

  it('blocks direct status jumps and tampering even for privileged writers', async () => {
    const instr2 = await one(
      `insert into instruments (owner_id, instrument_type, manufacturer, model, serial_number, capacity, location, jurisdiction_id)
       values ($1, 'fuel_dispenser', 'Tokheim', 'Quantium 510', 'TQ-88-1290', '40 L/min', 'Highway Fuels, NH-44', $2) returning id`,
      [U.merchant2, jalId]
    );
    const a2 = await one(`select * from mv_create_application($1, $2, 'initial')`, [U.merchant2, instr2.id]);
    await rejects(`update applications set status = 'APPROVED' where id = $1`, [a2.id], /not allowed/);
    await rejects(`update applications set status = 'CERTIFICATE_ISSUED' where id = $1`, [a2.id], /not allowed/);

    await rejects(`update certificates set expiry_date = expiry_date + 365`, [], /immutable/);
    await rejects(`update certificates set signed_serial_number = 'FORGED'`, [], /immutable/);
    await rejects(`delete from certificates`, [], /revoke instead/);
    await rejects(`delete from audit_logs`, [], /append-only/);
  });

  it('runs an idempotent expiry sweep with 30/15/0-day reminders', async () => {
    const cert = await one(`select id, expiry_date::text as exp from certificates limit 1`);
    const exp = `${cert.exp}T00:00:00Z`;
    const day = (offset) => {
      const d = new Date(exp);
      d.setUTCDate(d.getUTCDate() + offset);
      return d.toISOString().slice(0, 10);
    };

    const r1 = await one(`select mv_run_expiry_sweep($1::date) as r`, [day(-20)]);
    assert.equal(r1.r.marked_expiring_soon, 1);
    assert.equal(r1.r.reminders_created, 1);
    const r1b = await one(`select mv_run_expiry_sweep($1::date) as r`, [day(-20)]);
    assert.equal(r1b.r.reminders_created, 0, 'rerun must not duplicate');

    await one(`select mv_run_expiry_sweep($1::date) as r`, [day(-10)]);
    await one(`select mv_run_expiry_sweep($1::date) as r`, [day(-9)]);
    const r3 = await one(`select mv_run_expiry_sweep($1::date) as r`, [day(1)]);
    assert.equal(r3.r.marked_expired, 1);

    const types = (await db.query(
      `select reminder_type from reminder_logs where certificate_id = $1 order by reminder_type`,
      [cert.id]
    )).rows.map((r) => r.reminder_type);
    assert.deepEqual(types, ['DAY_30', 'DAY_15', 'DAY_0']);
    assert.equal((await one(`select status from certificates where id = $1`, [cert.id])).status, 'EXPIRED');

    await db.query(`select mv_revoke_certificate($1, $2, 'Seal tampered during field audit')`, [U.admin, cert.id]);
    await rejects(`select mv_revoke_certificate($1, $2, 'again')`, [U.admin, cert.id], /already revoked/);
  });

  it('scopes browser reads with RLS and blocks browser writes and RPCs', async () => {
    const count = async (role, uid, table) =>
      asUser(role, uid, async () => (await one(`select count(*)::int as n from ${table}`)).n);

    assert.equal(await count('authenticated', U.merchant, 'applications'), 1);
    assert.equal(await count('authenticated', U.merchant2, 'applications'), 1);
    assert.equal(await count('authenticated', U.merchant2, 'instruments'), 1);
    assert.equal(await count('authenticated', U.merchant2, 'certificates'), 0);
    assert.equal(await count('authenticated', U.officer, 'applications'), 1);
    assert.equal(await count('authenticated', U.officerOther, 'applications'), 0);
    assert.equal(await count('authenticated', U.officerOther, 'instruments'), 0);
    assert.equal(await count('authenticated', U.lab, 'applications'), 1);
    assert.equal(await count('authenticated', U.lab, 'certificates'), 0);
    assert.equal(await count('authenticated', U.admin, 'applications'), 2);
    assert.equal(await count('authenticated', U.merchant, 'audit_logs'), 0);
    assert.ok((await count('authenticated', U.admin, 'audit_logs')) > 0);
    // Merchant sees self + the officer, lab and approver on their case; nobody else.
    assert.equal(await count('authenticated', U.merchant, 'profiles'), 4);
    assert.equal(await count('authenticated', U.officerOther, 'profiles'), 1);
    assert.equal(await count('authenticated', U.merchant2, 'reminder_logs'), 0);

    await asUser('authenticated', U.merchant, async () => {
      await rejects(`update applications set status = 'APPROVED'`, [], /permission denied/);
      await rejects(`update profiles set role = 'admin' where id = auth.uid()`, [], /permission denied/);
      await rejects(`insert into audit_logs (action, entity_type) values ('x.y', 'z')`, [], /permission denied/);
      await rejects(`select mv_run_expiry_sweep()`, [], /permission denied/);
      await rejects(`select mv_reserve_certificate_number()`, [], /permission denied/);
    });
    await asUser('anon', null, async () => {
      await rejects(`select * from certificates`, [], /permission denied/);
      await rejects(`select * from profiles`, [], /permission denied/);
    });
  });

  it('shows case counterparts to each other but not to unrelated users', async () => {
    const visible = (viewer, target) =>
      asUser('authenticated', viewer, async () =>
        (await one(`select count(*)::int as n from profiles where id = $1`, [target])).n === 1
      );
    assert.equal(await visible(U.officer, U.merchant), true, 'officer sees applicant');
    assert.equal(await visible(U.lab, U.merchant), true, 'lab sees applicant');
    assert.equal(await visible(U.merchant, U.officer), true, 'applicant sees officer');
    assert.equal(await visible(U.officerOther, U.merchant), false);
    assert.equal(await visible(U.merchant2, U.merchant), false);
    assert.equal(await visible(U.merchant, U.admin), false);
  });

  it('registers and edits instruments through audited functions', async () => {
    const jur = (await one(`select id from jurisdictions where code = 'PB-LDH'`)).id;
    const reg = (serial, actor = U.merchant2) =>
      db.query(
        `select * from mv_register_instrument($1, 'bench_balance', 'Citizen Scale', 'CY-220', $2, '220 g', '', 'Lab bench 2, Gill Road', $3)`,
        [actor, serial, jur]
      );

    const created = (await reg('CS-77-001')).rows[0];
    assert.equal(created.accuracy_class, 'Class III');
    assert.equal(created.status, 'registered');
    await rejects(
      `select mv_register_instrument($1, 'bench_balance', ' citizen scale ', 'X', 'cs-77-001', '1 g', '', 'x', $2)`,
      [U.merchant, jur],
      /already registered/
    );
    await assert.rejects(() => reg('CS-77-002', U.officer), /not permitted/);

    await db.query(`update jurisdictions set is_active = false where id = $1`, [jur]);
    await assert.rejects(() => reg('CS-77-003'), /active jurisdiction/);
    await db.query(`update jurisdictions set is_active = true where id = $1`, [jur]);

    const edited = await one(`select * from mv_update_instrument($1, $2, p_location => 'Lab bench 3, Gill Road')`, [U.merchant2, created.id]);
    assert.equal(edited.location, 'Lab bench 3, Gill Road');
    assert.equal(edited.serial_number, 'CS-77-001', 'null params leave fields unchanged');
    await rejects(`select mv_update_instrument($1, $2, p_location => 'x')`, [U.merchant, created.id], /not found/);

    await db.query(`select mv_create_application($1, $2, 'initial')`, [U.merchant2, created.id]);
    await rejects(`select mv_update_instrument($1, $2, p_location => 'x')`, [U.merchant2, created.id], /under verification/);

    // The first instrument was certified earlier: identity is frozen for every writer.
    await rejects(`update instruments set serial_number = 'FORGED-1' where id = $1`, [instrumentId], /certified instrument/);
    await rejects(`update instruments set owner_id = $2 where id = $1`, [instrumentId, U.merchant2], /ownership/);

    const actions = (await db.query(
      `select action from audit_logs where entity_id = $1 order by id`, [created.id]
    )).rows.map((r) => r.action);
    assert.deepEqual(actions, ['instrument.registered', 'instrument.updated']);
  });

  it('lists eligible assignees by jurisdiction with workload', async () => {
    const instr = await one(
      `select * from mv_register_instrument($1, 'weighbridge', 'Avery', 'WB-60', 'AV-60-9001', '60 t', '', 'Mandi gate 2', $2)`,
      [U.merchant, jalId]
    );
    const app = await one(`select * from mv_create_application($1, $2, 'initial')`, [U.merchant, instr.id]);
    const officers = (await db.query(`select * from mv_eligible_assignees($1, 'officer')`, [app.id])).rows;
    assert.deepEqual(officers.map((o) => o.id).sort(), [U.officer, U.approverOfficer].sort(), 'only same-jurisdiction officers');
    assert.ok(officers.every((o) => typeof o.open_cases === 'number'));
    const labs = (await db.query(`select * from mv_eligible_assignees($1, 'lab')`, [app.id])).rows;
    assert.deepEqual(labs.map((l) => l.id), [U.lab]);
    await rejects(`select * from mv_eligible_assignees($1, 'merchant')`, [app.id], /officer or lab/);

    // Draft photo can be removed; submitted evidence is permanent.
    await db.query(`select mv_assign_officer($1, $2, $3)`, [U.admin, app.id, U.officer]);
    const ins = await one(`select * from mv_save_inspection_draft($1, $2, current_date, '{}'::jsonb, '{}'::jsonb, '', 'PASS')`, [U.officer, app.id]);
    const photo = await one(
      `select * from mv_add_inspection_photo($1, $2, $3, 'image/png', 500)`,
      [U.officer, ins.id, `${app.id}/${ins.id}/one.png`]
    );
    await rejects(`select mv_remove_inspection_photo($1, $2)`, [U.officerOther, photo.id], /not permitted|not found/);
    const path = (await one(`select mv_remove_inspection_photo($1, $2) as p`, [U.officer, photo.id])).p;
    assert.equal(path, `${app.id}/${ins.id}/one.png`);

    const kept = await one(`select * from mv_add_inspection_photo($1, $2, $3, 'image/png', 500)`, [U.officer, ins.id, `${app.id}/${ins.id}/two.png`]);
    await db.query(`select mv_submit_inspection($1, $2)`, [U.officer, app.id]);
    await rejects(`select mv_remove_inspection_photo($1, $2)`, [U.officer, kept.id], /cannot be removed/);
    await rejects(`delete from inspection_photos where id = $1`, [kept.id], /permanent/);

    const report = await one(`select id from lab_reports limit 1`);
    await rejects(`update lab_reports set result = 'FAIL' where id = $1`, [report.id], /cannot be changed/);
  });

  it('scopes officer approvers to their jurisdiction and exposes the case audit trail', async () => {
    const instr = await one(
      `select * from mv_register_instrument($1, 'weighing_scale', 'Avery', 'B-10', 'AV-B10-77', '10 kg', '', 'Stall 3', $2)`,
      [U.merchant2, jalId]
    );
    const app = await one(`select * from mv_create_application($1, $2, 'initial')`, [U.merchant2, instr.id]);
    await db.query(`select mv_assign_officer($1, $2, $3)`, [U.admin, app.id, U.officer]);
    await inspectAndSubmit(U.officer, app.id, 'PASS');

    // An approver from another jurisdiction cannot decide (reported as not found).
    await db.query(`update profiles set can_approve = true where id = $1`, [U.officerOther]);
    try {
      await rejects(`select mv_decide_application($1, $2, 'APPROVED')`, [U.officerOther, app.id], /not found/);
    } finally {
      await db.query(`update profiles set can_approve = false where id = $1`, [U.officerOther]);
    }
    await rejects(`select mv_decide_application($1, $2, 'REJECTED', $3)`, [U.approverOfficer, app.id, 'x'.repeat(2001)], /2000/);

    // The approver can see the people on a case they are reviewing.
    const names = await asUser('authenticated', U.approverOfficer, async () =>
      (await db.query(`select id from profiles where id = any($1)`, [[U.merchant2, U.officer]])).rows.length
    );
    assert.equal(names, 2);

    await db.query(`select mv_decide_application($1, $2, 'APPROVED', '  Within MPE  ')`, [U.approverOfficer, app.id]);
    const decided = await one(`select status, decision_reason, decided_by from applications where id = $1`, [app.id]);
    assert.deepEqual(decided, { status: 'APPROVED', decision_reason: 'Within MPE', decided_by: U.approverOfficer });

    const trail = (await db.query(`select * from mv_case_audit($1)`, [app.id])).rows;
    assert.deepEqual(
      trail.map((r) => r.action),
      ['application.submitted', 'application.assigned', 'inspection.submitted', 'application.approved']
    );
    assert.equal(trail.at(-1).actor_name, 'approverOfficer');
    assert.equal(trail.at(-1).actor_role, 'officer');

    // Browser roles cannot call it.
    await asUser('authenticated', U.admin, async () => {
      await rejects(`select * from mv_case_audit($1)`, [app.id], /permission denied/);
    });
  });

  it('issues certificates with scoped authority, supersedes old ones and serves public fields', async () => {
    const app = await one(
      `select a.* from applications a join instruments i on i.id = a.instrument_id
       where i.serial_number = 'AV-B10-77'`
    );
    assert.equal(app.status, 'APPROVED');
    const issue = (actor, appId, no, issue = 'current_date', expiry = 'current_date + 365') =>
      `select * from mv_issue_certificate('${actor}', '${appId}', '${no}', ${issue}, ${expiry}, '${SIG}', 'k1')`;
    const no1 = (await one(`select mv_reserve_certificate_number() as n`)).n;

    // Other-jurisdiction approver, and the inspecting officer even with authority.
    await db.query(`update profiles set can_approve = true where id = any($1)`, [[U.officerOther, U.officer]]);
    try {
      await rejects(issue(U.officerOther, app.id, no1), [], /not found/);
      await rejects(issue(U.officer, app.id, no1), [], /inspecting officer/);
    } finally {
      await db.query(`update profiles set can_approve = false where id = any($1)`, [[U.officerOther, U.officer]]);
    }
    await rejects(issue(U.approverOfficer, app.id, no1, `current_date - 10`), [], /Issue date/);
    await rejects(issue(U.approverOfficer, app.id, no1, 'current_date', 'current_date + 7'), [], /Expiry date/);
    await rejects(issue(U.approverOfficer, app.id, no1, 'current_date', `current_date + 2000`), [], /Expiry date/);

    const c1 = await one(issue(U.approverOfficer, app.id, no1));
    assert.equal(c1.status, 'VALID');
    assert.ok(c1.instrument_snapshot.inspection_date);

    // PDF path: fixed shape, set once, owner may trigger it.
    const pdf = `${c1.id}/${no1}.pdf`;
    await rejects(`select mv_set_certificate_pdf_path($1, $2, $3)`, [U.merchant2, c1.id, `${c1.id}/../x.pdf`], /Unexpected/);
    await rejects(`select mv_set_certificate_pdf_path($1, $2, $3)`, [U.merchant, c1.id, pdf], /not found/);
    await db.query(`select mv_set_certificate_pdf_path($1, $2, $3)`, [U.merchant2, c1.id, pdf]);
    await db.query(`select mv_set_certificate_pdf_path($1, $2, $3)`, [U.admin, c1.id, pdf]); // idempotent
    await rejects(`update certificates set pdf_path = 'other.pdf' where id = $1`, [c1.id], /cannot be replaced/);

    // Periodic re-verification supersedes the first certificate.
    const app2 = await one(`select * from mv_create_application($1, $2, 'periodic')`, [U.merchant2, app.instrument_id]);
    await db.query(`select mv_assign_officer($1, $2, $3)`, [U.admin, app2.id, U.officer]);
    await inspectAndSubmit(U.officer, app2.id, 'PASS');
    await db.query(`select mv_decide_application($1, $2, 'APPROVED')`, [U.admin, app2.id]);
    const no2 = (await one(`select mv_reserve_certificate_number() as n`)).n;
    const c2 = await one(issue(U.admin, app2.id, no2));

    const old = await one(`select status, superseded_by from certificates where id = $1`, [c1.id]);
    assert.deepEqual(old, { status: 'SUPERSEDED', superseded_by: c2.id });
    await rejects(`update certificates set superseded_by = null, status = 'VALID' where id = $1`, [c1.id], /not allowed|cannot be changed/);
    const live = await one(`select count(*)::int as n from certificates where instrument_id = $1 and status = 'VALID'`, [app.instrument_id]);
    assert.equal(live.n, 1);

    const pub = await one(`select * from mv_public_certificate($1)`, [` ${no1.toLowerCase()} `]);
    assert.equal(pub.status, 'SUPERSEDED');
    assert.equal(pub.superseded_by_number, no2);
    assert.equal(pub.signed_serial_number, 'AV-B10-77');
    assert.equal(pub.jurisdiction_name.length > 0, true);
    assert.equal(Object.hasOwn(pub, 'owner_id'), false);

    // A superseded certificate gets no reminders.
    const before = (await one(`select count(*)::int as n from reminder_logs where certificate_id = $1`, [c1.id])).n;
    await one(`select mv_run_expiry_sweep((current_date + 350)::date) as r`);
    const after = (await one(`select count(*)::int as n from reminder_logs where certificate_id = $1`, [c1.id])).n;
    assert.equal(after, before);

    await asUser('authenticated', U.merchant2, async () => {
      await rejects(`select * from mv_public_certificate($1)`, [no1], /permission denied/);
    });
    await asUser('anon', null, async () => {
      await rejects(`select * from mv_public_certificate($1)`, [no1], /permission denied/);
    });
  });

  it('runs the daily job serialised, lets merchants read reminders, and tracks abandoned uploads', async () => {
    const run = await one(`select mv_run_daily_expiry() as r`);
    assert.equal(run.r.skipped, false);
    assert.ok('reminders_created' in run.r);

    // Reminders: merchant2 owns certificates that are near expiry in the future sweep.
    // (An earlier test already swept day +350, which created the 15-day reminder.)
    const future = await one(`select mv_run_daily_expiry((current_date + 340)::date) as r`);
    assert.ok(future.r.reminders_created >= 1, JSON.stringify(future.r));
    const mine = (await db.query(`select id from reminder_logs where owner_id = $1 and read_at is null`, [U.merchant2])).rows;
    assert.ok(mine.length >= 1);
    await rejects(`select mv_mark_reminders_read($1, null)`, [U.admin], /not permitted|role/i);
    assert.equal((await one(`select mv_mark_reminders_read($1, $2) as n`, [U.merchant, mine.map((r) => r.id)])).n, 0, 'not the owner');
    assert.equal((await one(`select mv_mark_reminders_read($1, $2) as n`, [U.merchant2, [mine[0].id]])).n, 1);
    assert.equal((await one(`select mv_mark_reminders_read($1, $2) as n`, [U.merchant2, [mine[0].id]])).n, 0, 'idempotent');
    await rejects(`update reminder_logs set read_at = null where id = $1`, [mine[0].id], /cannot be changed/);
    await rejects(`update reminder_logs set message = 'x' where id = $1`, [mine[0].id], /cannot be changed/);
    await rejects(`delete from reminder_logs where id = $1`, [mine[0].id], /cannot be deleted/);

    // Upload intents: recorded for the inspection's own officer and path only.
    const instr = await one(
      `select * from mv_register_instrument($1, 'bench_balance', 'Citizen', 'CY-220', 'CZ-220-5', '220 g', '', 'Lab bench', $2)`,
      [U.merchant, jalId]
    );
    const app = await one(`select * from mv_create_application($1, $2, 'initial')`, [U.merchant, instr.id]);
    await db.query(`select mv_assign_officer($1, $2, $3)`, [U.admin, app.id, U.officer]);
    const ins = await one(`select * from mv_save_inspection_draft($1, $2, current_date, '{}'::jsonb, '{}'::jsonb, '', 'PASS')`, [U.officer, app.id]);
    const p1 = `${app.id}/${ins.id}/a.png`;
    const p2 = `${app.id}/${ins.id}/b.png`;
    await rejects(`select mv_record_upload_intent($1, $2, $3)`, [U.officerOther, ins.id, p1], /not found|permitted/);
    await rejects(`select mv_record_upload_intent($1, $2, $3)`, [U.officer, ins.id, `other/${ins.id}/x.png`], /does not belong/);
    await db.query(`select mv_record_upload_intent($1, $2, $3)`, [U.officer, ins.id, p1]);
    await db.query(`select mv_record_upload_intent($1, $2, $3)`, [U.officer, ins.id, p1]); // idempotent
    await db.query(`select mv_record_upload_intent($1, $2, $3)`, [U.officer, ins.id, p2]);
    await db.query(`select * from mv_add_inspection_photo($1, $2, $3, 'image/png', 500)`, [U.officer, ins.id, p1]);
    await db.query(`update upload_intents set created_at = now() - interval '2 days'`);

    const stale = (await db.query(`select * from mv_stale_upload_intents(24)`)).rows.map((r) => r.storage_path);
    assert.deepEqual(stale, [p2], 'only the never-attached upload');
    assert.equal((await one(`select mv_finish_upload_cleanup($1, 1) as n`, [stale])).n, 1);
    assert.equal((await one(`select count(*)::int as n from upload_intents`)).n, 0, 'attached intent tidied too');

    const status = (await db.query(`select * from mv_job_status() order by action`)).rows;
    assert.deepEqual(status.map((s) => s.action), ['job.expiry_sweep', 'job.upload_cleanup']);
    assert.equal(status[1].last_result.files_removed, 1);

    await asUser('authenticated', U.officer, async () => {
      await rejects(`select count(*) from upload_intents`, [], /permission denied/);
      await rejects(`select mv_run_daily_expiry()`, [], /permission denied/);
    });
  });

  it('records append-only chatbot feedback and shows it only to admins', async () => {
    const anon = await one(`select mv_record_chatbot_feedback(null, 'helpful', '', 'verify-certificate') as id`);
    assert.ok(anon.id);
    await db.query(`select mv_record_chatbot_feedback($1, 'wrong', '  Mention SMS  ', 'expiry-reminders')`, [U.merchant]);
    await db.query(`select mv_record_chatbot_feedback($1, 'not_helpful', 'Too long', 'verify-certificate')`, [U.officer]);

    await rejects(`select mv_record_chatbot_feedback(null, 'great')`, [], /Unknown feedback category/);
    await rejects(`select mv_record_chatbot_feedback(null, 'other', '', 'Bad Id!')`, [], /Unknown FAQ entry/);
    await rejects(`select mv_record_chatbot_feedback(null, 'other', repeat('x', 1001))`, [], /at most 1000/);

    const row = await one(`select user_id, feedback from chatbot_feedback where faq_id = 'expiry-reminders'`);
    assert.deepEqual(row, { user_id: U.merchant, feedback: 'Mention SMS' }, 'linked and trimmed');
    await rejects(`update chatbot_feedback set feedback = 'x'`, [], /cannot be changed/);
    await rejects(`delete from chatbot_feedback`, [], /cannot be changed/);

    const summary = (await db.query(`select * from mv_chatbot_feedback_summary($1, 30)`, [U.admin])).rows;
    assert.deepEqual(summary[0], { faq_id: 'verify-certificate', helpful: 1, not_helpful: 1, wrong: 0, other: 0, total: 2 });
    const recent = (await db.query(`select * from mv_chatbot_feedback_recent($1, 10)`, [U.admin])).rows;
    assert.deepEqual(recent.map((r) => r.feedback).sort(), ['Mention SMS', 'Too long']);
    await rejects(`select * from mv_chatbot_feedback_summary($1)`, [U.merchant], /not permitted/);
    await rejects(`select * from mv_chatbot_feedback_recent($1)`, [U.officer], /not permitted/);

    await asUser('authenticated', U.admin, async () => {
      assert.equal((await one(`select count(*)::int as n from chatbot_feedback`)).n, 0, 'no browser read policy');
      await rejects(`select mv_record_chatbot_feedback(null, 'helpful')`, [], /permission denied/);
    });
  });
});
