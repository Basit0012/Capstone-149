/**
 * Live smoke test against a running API + the hosted Supabase project.
 * Exercises the real auth, RLS and database functions that unit tests fake.
 *
 * Prerequisites: migrations applied, `npm run seed:demo` done, API running
 * (`npm run dev:backend`). Then, in another terminal:
 *
 *   npm --prefix backend run smoke
 *
 * Creates a clearly labelled instrument (serial "SMOKE-…") and application
 * owned by the demo merchant. Never run against production.
 */
import { createClient } from '@supabase/supabase-js';
import { loadDotEnv, parseConfig } from '../src/config/env.js';

loadDotEnv();
const config = parseConfig(process.env);
const API = (process.env.API_URL ?? `http://localhost:${config.port}`).replace(/\/+$/, '') + '/api/v1';
const PASSWORD = process.env.DEMO_PASSWORD ?? '';

let failures = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  -> ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
}

async function signIn(email: string): Promise<string> {
  const sb = createClient(config.supabaseUrl, config.supabaseAnonKey, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.signInWithPassword({ email, password: PASSWORD });
  if (error || !data.session) throw new Error(`Sign-in failed for ${email}: ${error?.message}`);
  return data.session.access_token;
}

async function call(token: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : null,
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

async function main() {
  if (config.nodeEnv === 'production') throw new Error('Refusing to run the smoke test with NODE_ENV=production.');
  if (PASSWORD.length < 12) throw new Error('Set DEMO_PASSWORD (same value used for seed:demo).');

  const health = await fetch(`${API}/health/ready`).then((r) => r.status).catch(() => 0);
  check('API is reachable and database is ready', health === 200, health);
  if (health !== 200) return;

  const [merchant, merchant2, officer, admin, approver] = await Promise.all([
    signIn('merchant.demo@example.com'),
    signIn('merchant2.demo@example.com'),
    signIn('officer.demo@example.com'),
    signIn('admin.demo@example.com'),
    signIn('approver.demo@example.com'),
  ]);

  const me = await call(merchant, 'GET', '/me');
  check('GET /me returns the merchant profile', me.status === 200 && me.body.data?.role === 'merchant', me.body);

  const jur = await call(merchant, 'GET', '/jurisdictions');
  const jurisdictionId = jur.body.data?.find((j: { code: string }) => j.code === 'PB-JAL-C')?.id;
  check('jurisdictions are seeded', Boolean(jurisdictionId), jur.body);

  const serial = `SMOKE-${Date.now()}`;
  const reg = await call(merchant, 'POST', '/instruments', {
    instrumentType: 'weighing_scale',
    manufacturer: 'Smoke Test Scales',
    model: 'ST-1',
    serialNumber: serial,
    capacity: '30 kg',
    location: 'Smoke test counter',
    jurisdictionId,
  });
  check('merchant registers an instrument', reg.status === 201, reg.body);
  const instrumentId = reg.body.data?.id;

  const dup = await call(merchant2, 'POST', '/instruments', {
    instrumentType: 'weighing_scale',
    manufacturer: 'smoke test scales',
    model: 'X',
    serialNumber: serial.toLowerCase(),
    capacity: '1 kg',
    location: 'Another counter',
    jurisdictionId,
  });
  check('duplicate manufacturer+serial is rejected (409)', dup.status === 409, dup.body);

  const peek = await call(merchant2, 'GET', `/instruments/${instrumentId}`);
  check('another merchant cannot see the instrument (404)', peek.status === 404, peek.status);

  const officerPeek = await call(officer, 'GET', `/instruments/${instrumentId}`);
  check('an unassigned officer cannot see the instrument (404)', officerPeek.status === 404, officerPeek.status);

  const app = await call(merchant, 'POST', '/applications', { instrumentId, verificationType: 'initial', notes: 'Smoke test' });
  check('merchant submits an application', app.status === 201 && app.body.data?.status === 'SUBMITTED', app.body);
  const applicationId = app.body.data?.id;

  const again = await call(merchant, 'POST', '/applications', { instrumentId, verificationType: 'initial' });
  check('second open application is rejected (409)', again.status === 409, again.body);

  const locked = await call(merchant, 'PATCH', `/instruments/${instrumentId}`, { location: 'Moved' });
  check('instrument is locked while under verification (409)', locked.status === 409, locked.body);

  const adminView = await call(admin, 'GET', `/applications/${applicationId}`);
  check(
    'admin sees the case with assignOfficer as next action',
    adminView.status === 200 && adminView.body.data?.allowedActions?.includes('assignOfficer'),
    adminView.body
  );
  check(
    'status history has the SUBMITTED entry',
    adminView.body.data?.history?.[0]?.toStatus === 'SUBMITTED',
    adminView.body.data?.history
  );

  const m2List = await call(merchant2, 'GET', `/applications?instrumentId=${instrumentId}`);
  check('another merchant sees none of it in lists', m2List.status === 200 && m2List.body.page?.total === 0, m2List.body);

  const officerList = await call(officer, 'GET', '/applications?assignedToMe=true');
  check('officer queue loads', officerList.status === 200, officerList.body);

  // ---- Phase 5: assignment, inspection, evidence -------------------------
  const assignees = await call(admin, 'GET', `/applications/${applicationId}/assignees?role=officer`);
  const me2 = await call(officer, 'GET', '/me');
  const officerId = me2.body.data?.id;
  check(
    'eligible officers include the demo officer',
    assignees.status === 200 && assignees.body.data?.some((o: { id: string }) => o.id === officerId),
    assignees.body
  );

  const assigned = await call(admin, 'POST', `/applications/${applicationId}/assign`, { officerId });
  check('admin assigns the officer', assigned.status === 200 && assigned.body.data?.status === 'ASSIGNED', assigned.body);

  const today = new Date().toISOString().slice(0, 10);
  const form = await call(officer, 'GET', '/reference/inspection-form');
  const checklist = Object.fromEntries(
    (form.body.data?.checklist ?? []).map((i: { key: string }) => [i.key, 'pass'])
  );
  const draft = await call(officer, 'PUT', `/applications/${applicationId}/inspection`, {
    inspectionDate: today,
    result: 'PASS',
    checklist,
    observations: { referenceStandards: 'Smoke test weights', mpeApplied: '±5 g' },
  });
  check('officer saves an inspection draft', draft.status === 200 && draft.body.data?.canEdit === true, draft.body);

  const merchantPeek = await call(merchant, 'GET', `/applications/${applicationId}/inspection`);
  check('merchant cannot see the draft', merchantPeek.body.data?.inspection === null, merchantPeek.body);

  const sb = createClient(config.supabaseUrl, config.supabaseAnonKey, { auth: { persistSession: false } });
  async function upload(bytes: Uint8Array, contentType: string) {
    const prep = await call(officer, 'POST', `/applications/${applicationId}/inspection/photo-uploads`, {
      contentType,
      sizeBytes: bytes.length,
    });
    if (prep.status !== 201) return { prep, attach: null };
    const { error } = await sb.storage
      .from(prep.body.data.bucket)
      .uploadToSignedUrl(prep.body.data.path, prep.body.data.token, new Blob([bytes], { type: contentType }), { contentType });
    if (error) return { prep, attach: { status: 0, body: { uploadError: error.message } } };
    const attach = await call(officer, 'POST', `/applications/${applicationId}/inspection/photos`, {
      path: prep.body.data.path,
      caption: 'Smoke test photo',
    });
    return { prep, attach };
  }

  const fake = await upload(new TextEncoder().encode('<html>not an image</html>'), 'image/png');
  check('non-image bytes are rejected after upload', fake.attach?.status === 400, fake.attach?.body ?? fake.prep.body);

  const png = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='),
    (c) => c.charCodeAt(0)
  );
  const real = await upload(png, 'image/png');
  check(
    'a real PNG uploads via signed URL and attaches',
    real.attach?.status === 201 && real.attach.body.data?.photos?.length === 1,
    real.attach?.body ?? real.prep.body
  );
  const photoUrl = real.attach?.body.data?.photos?.[0]?.url;
  const download = photoUrl ? await fetch(photoUrl).then((r) => r.status) : 0;
  check('signed download URL serves the photo', download === 200, download);

  const submitted = await call(officer, 'POST', `/applications/${applicationId}/inspection/submit`);
  check(
    'officer submits; case is INSPECTED',
    submitted.status === 200 && submitted.body.data?.application?.status === 'INSPECTED',
    submitted.body
  );

  const locked2 = await call(officer, 'PUT', `/applications/${applicationId}/inspection`, { remarks: 'late edit' });
  check('submitted inspection is read-only (409)', locked2.status === 409, locked2.body);

  const merchantSees = await call(merchant, 'GET', `/applications/${applicationId}/inspection`);
  check(
    'merchant now sees the submitted inspection',
    merchantSees.body.data?.inspection?.status === 'SUBMITTED' && merchantSees.body.data?.photos?.length === 1,
    merchantSees.body
  );

  const adminNext = await call(admin, 'GET', `/applications/${applicationId}`);
  check('admin is offered the decision step', adminNext.body.data?.allowedActions?.includes('decide'), adminNext.body.data?.allowedActions);

  // ---- Phase 6: decision and audit ----------------------------------------
  const ownCase = await call(officer, 'POST', `/applications/${applicationId}/decision`, { decision: 'APPROVED' });
  check('officer without approval authority cannot decide (403)', ownCase.status === 403, ownCase.body);

  const review = await call(approver, 'GET', `/applications/${applicationId}/review`);
  check(
    'approver sees the review with no blockers',
    review.status === 200 && review.body.data?.canDecide === true && review.body.data?.approveBlockers?.length === 0,
    review.body
  );
  check(
    'approver can see who applied and who inspected',
    Boolean(review.body.data?.application?.applicant?.fullName && review.body.data?.application?.assignedOfficer?.fullName),
    review.body.data?.application
  );

  const noReason = await call(approver, 'POST', `/applications/${applicationId}/decision`, { decision: 'REJECTED' });
  check('rejection without a reason is refused (400)', noReason.status === 400, noReason.body);

  const approved = await call(approver, 'POST', `/applications/${applicationId}/decision`, {
    decision: 'APPROVED',
    reason: 'Smoke test approval',
  });
  check(
    'approver approves; decider is recorded',
    approved.status === 200 && approved.body.data?.status === 'APPROVED' && Boolean(approved.body.data?.decidedBy),
    approved.body
  );

  const twice = await call(approver, 'POST', `/applications/${applicationId}/decision`, { decision: 'APPROVED' });
  check('a decided case cannot be decided again (409)', twice.status === 409, twice.body);

  const trail = await call(admin, 'GET', `/applications/${applicationId}/audit`);
  const actions = (trail.body.data ?? []).map((e: { action: string }) => e.action);
  check(
    'case audit trail covers submit, assign, inspection and approval',
    ['application.submitted', 'application.assigned', 'inspection.submitted', 'application.approved'].every((a) =>
      actions.includes(a)
    ),
    actions
  );

  const logs = await call(admin, 'GET', `/admin/audit-logs?action=application.approved&entityId=${applicationId}`);
  check('admin audit search finds the approval', logs.status === 200 && logs.body.page?.total === 1, logs.body);
  const merchantLogs = await call(merchant, 'GET', '/admin/audit-logs');
  check('merchant cannot read the audit log (403)', merchantLogs.status === 403, merchantLogs.body);

  // ---- Phase 7: certificate, PDF, public verification, revocation ---------
  const issuedRes = await call(approver, 'POST', `/applications/${applicationId}/certificate`);
  const cert = issuedRes.body.data;
  check(
    'approver issues a signed certificate with its PDF',
    issuedRes.status === 201 && /^MV-\d{4}-\d{6,}$/.test(cert?.certificateNumber ?? '') && cert?.hasPdf === true,
    issuedRes.body
  );
  if (issuedRes.status !== 201) return;

  const pdfLink = await call(merchant, 'GET', `/certificates/${cert.id}/pdf`);
  const pdfRes = pdfLink.body.data?.url ? await fetch(pdfLink.body.data.url) : null;
  const pdfHead = pdfRes ? Buffer.from(await pdfRes.arrayBuffer()).subarray(0, 5).toString() : '';
  check('merchant downloads the certificate PDF', pdfRes?.status === 200 && pdfHead === '%PDF-', pdfLink.body);

  const otherPdf = await call(merchant2, 'GET', `/certificates/${cert.id}/pdf`);
  check("another merchant cannot get the PDF (404)", otherPdf.status === 404, otherPdf.body);

  const seal = new URL(cert.verifyUrl).searchParams.get('s') ?? '';
  const pub = async (q: string) => {
    const r = await fetch(`${API}/public/verify/${cert.certificateNumber}?${q}`);
    return { status: r.status, body: (await r.json()) as { data?: { result?: string } } };
  };
  const viaQr = await pub(`s=${seal}`);
  check('public verification via QR seal says VALID (no sign-in)', viaQr.body.data?.result === 'VALID', viaQr.body);
  const viaSerial = await pub(`serial=${encodeURIComponent(serial.toLowerCase())}`);
  check('public verification via typed serial says VALID', viaSerial.body.data?.result === 'VALID', viaSerial.body);
  const forged = await pub(`s=${(seal[0] === 'A' ? 'B' : 'A') + seal.slice(1)}`);
  check('an altered seal is reported INVALID', forged.body.data?.result === 'INVALID', forged.body);
  const wrongSerial = await pub('serial=NOT-THIS-ONE');
  check('a wrong serial reveals nothing (NOT_FOUND)', wrongSerial.body.data?.result === 'NOT_FOUND', wrongSerial.body);

  const revoked = await call(admin, 'POST', `/certificates/${cert.id}/revoke`, { reason: 'Smoke test revocation' });
  check('admin revokes the smoke-test certificate', revoked.status === 200 && revoked.body.data?.status === 'REVOKED', revoked.body);
  const afterRevoke = await pub(`s=${seal}`);
  check('public verification now says REVOKED', afterRevoke.body.data?.result === 'REVOKED', afterRevoke.body);

  // ---- Phase 8: scheduled jobs and reminders --------------------------------
  const jobs = await call(admin, 'GET', '/admin/jobs');
  check(
    'admin sees both scheduled jobs',
    jobs.status === 200 && jobs.body.data?.length === 2,
    jobs.body
  );
  const sweep = await call(admin, 'POST', '/admin/jobs/expiry-sweep/run');
  check('expiry sweep runs on demand', sweep.status === 200 && sweep.body.data?.result?.skipped === false, sweep.body);
  const sweepAgain = await call(admin, 'POST', '/admin/jobs/expiry-sweep/run');
  check(
    'a second sweep the same day creates no duplicate reminders',
    sweepAgain.status === 200 && sweepAgain.body.data?.result?.reminders_created === 0,
    sweepAgain.body
  );
  const cleanup = await call(admin, 'POST', '/admin/jobs/upload-cleanup/run');
  check('upload cleanup runs on demand', cleanup.status === 200, cleanup.body);
  const merchantJobs = await call(merchant, 'POST', '/admin/jobs/expiry-sweep/run');
  check('merchant cannot run jobs (403)', merchantJobs.status === 403, merchantJobs.body);

  const reminders = await call(merchant, 'GET', '/reminders');
  check('merchant reminder list loads', reminders.status === 200 && typeof reminders.body.unreadCount === 'number', reminders.body);
  const readAll = await call(merchant, 'POST', '/reminders/read', {});
  check('merchant marks reminders read', readAll.status === 200 && readAll.body.data?.unreadCount === 0, readAll.body);

  // Phase 9: FAQ chatbot
  const anonChat = await call('', 'POST', '/chatbot/message', { message: 'How do I check a certificate is genuine?' });
  check(
    'chatbot answers anonymous visitors from the FAQ',
    anonChat.status === 200 && anonChat.body.data?.faqId === 'verify-certificate',
    anonChat.body
  );
  const certNo = 'MV-2026-000001';
  const lookup = await call(merchant, 'POST', '/chatbot/message', { message: `What is the status of ${certNo}?` });
  check(
    'chatbot refuses record lookups',
    lookup.status === 200 && lookup.body.data?.source === 'guardrail' && !JSON.stringify(lookup.body).includes(certNo),
    lookup.body
  );
  const rating = await call(merchant, 'POST', '/chatbot/feedback', { category: 'helpful', faqId: 'verify-certificate' });
  check('chatbot feedback is recorded', rating.status === 201, rating.body);
  const feedbackView = await call(admin, 'GET', '/admin/chatbot-feedback?days=1');
  check(
    'admin sees chatbot feedback summary',
    feedbackView.status === 200 && feedbackView.body.data?.summary?.some((s: { faqId: string }) => s.faqId === 'verify-certificate'),
    feedbackView.body
  );
  const merchantFeedbackView = await call(merchant, 'GET', '/admin/chatbot-feedback');
  check('merchant cannot read chatbot feedback (403)', merchantFeedbackView.status === 403, merchantFeedbackView.body);
}

main()
  .catch((err) => {
    console.error((err as Error).message);
    failures += 1;
  })
  .finally(() => {
    console.log(failures === 0 ? '\nAll smoke checks passed.' : `\n${failures} smoke check(s) failed.`);
    process.exit(failures === 0 ? 0 : 1);
  });
