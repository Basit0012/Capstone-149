import { randomUUID } from 'node:crypto';
import type {
  ApplicationRepository,
  AssignmentRepository,
  AuditRepository,
  CertificateRepository,
  CertificateRow,
  CertificateStorage,
  EvidenceStorage,
  JobRepository,
  ReminderRepository,
  ReminderRow,
  InspectionRepository,
  InstrumentRepository,
  LabRepository,
} from '../../src/deps.js';
import { applicationActions, instrumentActions, OPEN_STATUSES, type ApplicationStatus } from '../../src/domain/workflow.js';
import { AppError } from '../../src/lib/errors.js';
import { daysBetween, todayInAppZone } from '../../src/domain/certificate.js';
import type {
  Application,
  ApplicationDetail,
  AuditEntry,
  Instrument,
  InspectionRecord,
  InstrumentDetail,
  LabAssignmentView,
  PhotoRecord,
  Profile,
  RequestViewer,
} from '../../src/types/domain.js';

/**
 * In-memory stand-ins for the Supabase repositories. They imitate RLS
 * visibility and the database rules closely enough to test the HTTP layer;
 * the real rules are tested against Postgres in supabase/tests.
 */
export function createWorkflowFakes(profiles: Map<string, Profile>) {
  const instruments = new Map<string, Instrument>();
  const applications = new Map<string, Application>();
  const viewers: RequestViewer[] = [];
  let seq = 0;

  const labAssignments = new Map<string, LabAssignmentView>();
  const inspections = new Map<string, { inspection: InspectionRecord; photos: PhotoRecord[] }>();
  const objects = new Map<string, Uint8Array>();
  const removedObjects: string[] = [];
  const auditLog: AuditEntry[] = [];
  const uploadIntents = new Map<string, { createdAt: number }>();
  const evidenceControl = { failRemovals: false };
  const reminders = new Map<string, ReminderRow & { ownerId: string; certificateId: string }>();
  const jobRuns: Array<{ action: string; at: string; result: Record<string, unknown> }> = [];

  const canSeeApp = (v: RequestViewer, a: Application) =>
    v.role === 'admin' ||
    (v.role === 'merchant' && a.applicantId === v.userId) ||
    (v.role === 'officer' && a.assignedOfficerId === v.userId) ||
    (v.role === 'officer' &&
      v.canApprove &&
      ['INSPECTED', 'APPROVED', 'CERTIFICATE_ISSUED'].includes(a.status) &&
      instruments.get(a.instrument!.id)?.jurisdictionId === profiles.get(v.userId)?.jurisdictionId) ||
    (v.role === 'lab' &&
      [...labAssignments.values()].some((l) => l.application?.id === a.id && l.labUserId === v.userId));

  const canSeeInstrument = (v: RequestViewer, i: Instrument) =>
    v.role === 'admin' ||
    (v.role === 'merchant' && i.ownerId === v.userId) ||
    [...applications.values()].some((a) => a.instrument?.id === i.id && canSeeApp(v, a));

  const page = <T>(rows: T[], p: number, size: number) => ({
    data: rows.slice((p - 1) * size, p * size),
    page: { page: p, pageSize: size, total: rows.length },
  });

  const instrumentDetail = (v: RequestViewer, i: Instrument): InstrumentDetail => {
    const apps = [...applications.values()].filter((a) => a.instrument?.id === i.id);
    const hasOpenApplication = apps.some((a) => OPEN_STATUSES.includes(a.status));
    return {
      ...i,
      applications: apps,
      hasCertificate: false,
      allowedActions: instrumentActions({ ...i, hasCertificate: false, hasOpenApplication }, v),
    };
  };

  const appDetail = (v: RequestViewer, a: Application): ApplicationDetail => ({
    ...a,
    history: [],
    inspections: [],
    allowedActions: applicationActions(a, v),
  });

  const instrumentRepo: InstrumentRepository = {
    async list(v, q) {
      viewers.push(v);
      let rows = [...instruments.values()].filter((i) => canSeeInstrument(v, i));
      if (q.status) rows = rows.filter((i) => i.status === q.status);
      if (q.search) rows = rows.filter((i) => i.serialNumber.toLowerCase().includes(q.search!.toLowerCase()));
      return page(rows, q.page, q.pageSize);
    },
    async getById(v, id) {
      viewers.push(v);
      const i = instruments.get(id);
      return i && canSeeInstrument(v, i) ? instrumentDetail(v, i) : null;
    },
    async register(v, input) {
      viewers.push(v);
      const dup = [...instruments.values()].some(
        (i) =>
          i.manufacturer.toLowerCase() === input.manufacturer.toLowerCase() &&
          i.serialNumber.toLowerCase() === input.serialNumber.toLowerCase()
      );
      if (dup) throw new AppError('CONFLICT', 'An instrument with this manufacturer and serial number is already registered');
      const now = new Date().toISOString();
      const owner = profiles.get(v.userId)!;
      const row: Instrument = {
        id: randomUUID(),
        ownerId: v.userId,
        owner: { id: owner.id, fullName: owner.fullName },
        ...input,
        jurisdiction: null,
        status: 'registered',
        createdAt: now,
        updatedAt: now,
      };
      instruments.set(row.id, row);
      return instrumentDetail(v, row);
    },
    async update(v, id, patch) {
      viewers.push(v);
      const i = instruments.get(id);
      if (!i || i.ownerId !== v.userId) throw new AppError('NOT_FOUND', 'Instrument not found');
      if (!['registered', 'rejected'].includes(i.status)) {
        throw new AppError('INVALID_STATE', 'This instrument cannot be edited while it is under verification or certified');
      }
      const next = { ...i, ...patch, updatedAt: new Date().toISOString() };
      instruments.set(id, next);
      return instrumentDetail(v, next);
    },
  };

  const applicationRepo: ApplicationRepository = {
    async list(v, q) {
      viewers.push(v);
      let rows = [...applications.values()].filter((a) => canSeeApp(v, a));
      if (q.statuses?.length) rows = rows.filter((a) => q.statuses!.includes(a.status));
      if (q.unassigned) rows = rows.filter((a) => a.assignedOfficerId === null);
      return page(rows, q.page, q.pageSize);
    },
    async getById(v, id) {
      viewers.push(v);
      const a = applications.get(id);
      return a && canSeeApp(v, a) ? appDetail(v, a) : null;
    },
    async create(v, input) {
      viewers.push(v);
      const i = instruments.get(input.instrumentId);
      if (!i || i.ownerId !== v.userId) throw new AppError('NOT_FOUND', 'Instrument not found');
      const open = [...applications.values()].some((a) => a.instrument?.id === i.id && OPEN_STATUSES.includes(a.status));
      if (open) throw new AppError('CONFLICT', 'An application is already open for this instrument');
      const now = new Date().toISOString();
      seq += 1;
      const a: Application = {
        id: randomUUID(),
        applicationNumber: `APP-2026-${String(seq).padStart(6, '0')}`,
        status: 'SUBMITTED',
        attemptNo: 1,
        verificationType: input.verificationType,
        submittedAt: now,
        updatedAt: now,
        applicantId: v.userId,
        assignedOfficerId: null,
        applicantNotes: input.notes,
        decisionReason: null,
        decidedAt: null,
        assignedAt: null,
        createdAt: now,
        instrument: i,
        applicant: null,
        assignedOfficer: null,
        decidedBy: null,
        jurisdiction: null,
      };
      applications.set(a.id, a);
      instruments.set(i.id, { ...i, status: 'pending_verification' });
      return appDetail(v, a);
    },
    async resubmit(v, id, notes) {
      viewers.push(v);
      const a = applications.get(id);
      if (!a || a.applicantId !== v.userId) throw new AppError('NOT_FOUND', 'Application not found');
      if (a.status !== 'REJECTED') throw new AppError('INVALID_STATE', 'Only rejected applications can be resubmitted');
      const next: Application = {
        ...a,
        status: 'SUBMITTED',
        attemptNo: a.attemptNo + 1,
        assignedOfficerId: null,
        decisionReason: null,
        applicantNotes: notes,
      };
      applications.set(id, next);
      return appDetail(v, next);
    },
    async decide(v, id, decision, reason) {
      viewers.push(v);
      const a = applications.get(id);
      if (!a || !canSeeApp(v, a)) throw new AppError('NOT_FOUND', 'Application not found');
      if (!v.canApprove) throw new AppError('FORBIDDEN', 'You do not hold approval authority');
      if (a.status !== 'INSPECTED') throw new AppError('INVALID_STATE', `Cannot decide an application in ${a.status} status`);
      const at = new Date().toISOString();
      const next: Application = {
        ...a,
        status: decision,
        decisionReason: reason,
        decidedAt: at,
        decidedBy: { id: v.userId, fullName: profiles.get(v.userId)!.fullName },
      };
      applications.set(id, next);
      auditLog.push({
        id: auditLog.length + 1,
        action: decision === 'APPROVED' ? 'application.approved' : 'application.rejected',
        entityType: 'application',
        entityId: id,
        actor: { id: v.userId, fullName: profiles.get(v.userId)!.fullName, role: v.role },
        before: { status: 'INSPECTED' },
        after: { status: decision, reason },
        metadata: {},
        createdAt: at,
      });
      return appDetail(v, next);
    },
  };

  /** Test helper: move an application to any state (simulates officer/admin steps). */
  function setApplication(id: string, patch: Partial<Application> & { status?: ApplicationStatus }) {
    const a = applications.get(id)!;
    applications.set(id, { ...a, ...patch });
  }

  const instrumentOf = (a: Application) => instruments.get(a.instrument!.id)!;

  const assignmentRepo: AssignmentRepository = {
    async eligibleAssignees(applicationId, role) {
      const a = applications.get(applicationId);
      if (!a) throw new AppError('NOT_FOUND', 'Application not found');
      return [...profiles.values()]
        .filter((p) => p.role === role && p.accountStatus === 'active')
        .filter((p) => role === 'lab' || p.jurisdictionId === instrumentOf(a).jurisdictionId)
        .map((p) => ({ id: p.id, fullName: p.fullName, organization: p.organization, jurisdictionId: p.jurisdictionId, openCases: 0 }));
    },
    async assignOfficer(actorId, applicationId, officerId) {
      const a = applications.get(applicationId);
      if (!a) throw new AppError('NOT_FOUND', 'Application not found');
      if (!['SUBMITTED', 'ASSIGNED'].includes(a.status)) throw new AppError('INVALID_STATE', 'Cannot assign');
      const o = profiles.get(officerId);
      if (!o || o.role !== 'officer') throw new AppError('VALIDATION_FAILED', 'Assignee must be an active inspection officer');
      if (o.jurisdictionId !== instrumentOf(a).jurisdictionId) {
        throw new AppError('VALIDATION_FAILED', 'Officer jurisdiction does not match the application');
      }
      void actorId;
      setApplication(applicationId, { status: 'ASSIGNED', assignedOfficerId: officerId, assignedAt: new Date().toISOString() });
    },
    async assignLab(actorId, applicationId, labUserId) {
      const a = applications.get(applicationId);
      if (!a) throw new AppError('NOT_FOUND', 'Application not found');
      if (a.status !== 'ASSIGNED') throw new AppError('INVALID_STATE', 'Laboratories can only be assigned while ASSIGNED');
      const l = profiles.get(labUserId);
      if (!l || l.role !== 'lab') throw new AppError('VALIDATION_FAILED', 'Assignee must be an active laboratory user');
      void actorId;
      const i = instrumentOf(a);
      const id = randomUUID();
      labAssignments.set(id, {
        id,
        status: 'ASSIGNED',
        attemptNo: a.attemptNo,
        assignedAt: new Date().toISOString(),
        labUserId,
        lab: { id: l.id, fullName: l.fullName, organization: 'Accredited Lab' },
        application: { id: a.id, applicationNumber: a.applicationNumber, status: a.status, attemptNo: a.attemptNo },
        instrument: { id: i.id, instrumentType: i.instrumentType, manufacturer: i.manufacturer, model: i.model, serialNumber: i.serialNumber, location: i.location },
        report: null,
      });
    },
  };

  const inspectionRepo: InspectionRepository = {
    async getCurrent(v, applicationId) {
      const a = applications.get(applicationId);
      if (!a || !canSeeApp(v, a)) return null;
      const entry = inspections.get(`${applicationId}:${a.attemptNo}`);
      const visible = entry && (entry.inspection.status === 'SUBMITTED' || entry.inspection.officerId === v.userId || v.role === 'admin');
      return {
        application: { id: a.id, status: a.status, attemptNo: a.attemptNo, assignedOfficerId: a.assignedOfficerId },
        inspection: visible ? entry.inspection : null,
        photos: visible ? entry.photos : [],
      };
    },
    async saveDraft(actorId, applicationId, d) {
      const a = applications.get(applicationId)!;
      if (a.assignedOfficerId !== actorId) throw new AppError('NOT_FOUND', 'Application not found in your assigned cases');
      if (d.inspectionDate && d.inspectionDate > todayInAppZone()) {
        throw new AppError('VALIDATION_FAILED', 'Inspection date cannot be in the future');
      }
      const key = `${applicationId}:${a.attemptNo}`;
      const existing = inspections.get(key);
      inspections.set(key, {
        inspection: {
          id: existing?.inspection.id ?? randomUUID(),
          attemptNo: a.attemptNo,
          officerId: actorId,
          status: 'DRAFT',
          submittedAt: null,
          ...d,
        },
        photos: existing?.photos ?? [],
      });
    },
    async addPhoto(actorId, inspectionId, p) {
      const entry = [...inspections.values()].find((e) => e.inspection.id === inspectionId)!;
      if (entry.inspection.officerId !== actorId) throw new AppError('NOT_FOUND', 'Inspection not found');
      entry.photos.push({ id: randomUUID(), ...p, createdAt: new Date().toISOString() });
    },
    async removePhoto(actorId, photoId) {
      const entry = [...inspections.values()].find((e) => e.photos.some((p) => p.id === photoId));
      if (!entry || entry.inspection.officerId !== actorId) throw new AppError('NOT_FOUND', 'Photo not found');
      const photo = entry.photos.find((p) => p.id === photoId)!;
      entry.photos = entry.photos.filter((p) => p.id !== photoId);
      return photo.storagePath;
    },
    async recordUploadIntent(actorId, inspectionId, path) {
      const entry = [...inspections.values()].find((e) => e.inspection.id === inspectionId);
      if (!entry || entry.inspection.officerId !== actorId) throw new AppError('NOT_FOUND', 'Inspection not found');
      uploadIntents.set(path, { createdAt: Date.now() });
    },
    async submit(actorId, applicationId) {
      const a = applications.get(applicationId)!;
      const entry = inspections.get(`${applicationId}:${a.attemptNo}`)!;
      if (entry.inspection.officerId !== actorId) throw new AppError('NOT_FOUND', 'Not found');
      entry.inspection = { ...entry.inspection, status: 'SUBMITTED', submittedAt: new Date().toISOString() };
      setApplication(applicationId, { status: 'INSPECTED' });
    },
  };

  const labRepo: LabRepository = {
    async list(v, q) {
      let rows = [...labAssignments.values()].filter((l) => v.role === 'admin' || l.labUserId === v.userId);
      if (q.status) rows = rows.filter((l) => l.status === q.status);
      return page(rows, q.page, q.pageSize);
    },
    async getById(v, id) {
      const l = labAssignments.get(id);
      return l && (v.role === 'admin' || l.labUserId === v.userId) ? l : null;
    },
    async forApplication(v, applicationId) {
      return [...labAssignments.values()].filter(
        (l) => l.application?.id === applicationId && (v.role !== 'lab' || l.labUserId === v.userId)
      );
    },
    async submitReport(actorId, id, r) {
      const l = labAssignments.get(id);
      if (!l || l.labUserId !== actorId) throw new AppError('NOT_FOUND', 'Lab assignment not found');
      if (l.status !== 'ASSIGNED') throw new AppError('INVALID_STATE', 'Findings were already submitted for this assignment');
      labAssignments.set(id, { ...l, status: 'REPORTED', report: { ...r, submittedAt: new Date().toISOString() } });
    },
  };

  const auditRepo: AuditRepository = {
    async list(v, q) {
      if (v.role !== 'admin') return page([], q.page, q.pageSize); // RLS: admins only
      let rows = [...auditLog].reverse();
      if (q.action) rows = rows.filter((r) => (q.action!.endsWith('.') ? r.action.startsWith(q.action!) : r.action === q.action));
      if (q.entityType) rows = rows.filter((r) => r.entityType === q.entityType);
      if (q.entityId) rows = rows.filter((r) => r.entityId === q.entityId);
      if (q.actorId) rows = rows.filter((r) => r.actor?.id === q.actorId);
      if (q.from) rows = rows.filter((r) => r.createdAt >= q.from!);
      if (q.to) rows = rows.filter((r) => r.createdAt < q.to!);
      return page(rows, q.page, q.pageSize);
    },
    async caseTrail(applicationId) {
      return auditLog.filter((r) => r.entityId === applicationId);
    },
  };

  // ---- certificates -------------------------------------------------------
  type StoredCert = CertificateRow & { jurisdictionName: string };
  const certificates = new Map<string, StoredCert>();
  const certificateFiles = new Map<string, Uint8Array>();
  let certSeq = 0;
  const fileStore = { failPuts: false };

  const canSeeCert = (v: RequestViewer, c: StoredCert) => {
    if (v.role === 'admin') return true;
    if (v.role === 'merchant') return c.ownerId === v.userId;
    if (v.role === 'officer') return c.issuedBy?.id === v.userId || applications.get(c.applicationId)?.assignedOfficerId === v.userId;
    return false;
  };

  const certificateRepo: CertificateRepository = {
    async list(v, q) {
      let rows = [...certificates.values()].filter((c) => canSeeCert(v, c));
      if (q.statuses?.length) rows = rows.filter((c) => q.statuses!.includes(c.storedStatus));
      if (q.search) rows = rows.filter((c) => c.certificateNumber.includes(q.search!.toUpperCase()));
      return page(rows, q.page, q.pageSize);
    },
    async getById(v, id) {
      const c = certificates.get(id);
      return c && canSeeCert(v, c) ? c : null;
    },
    async documentSource(id) {
      return certificates.get(id) ?? null;
    },
    async reserveNumber() {
      certSeq += 1;
      return `MV-2026-${String(certSeq).padStart(6, '0')}`;
    },
    async issue(actorId, applicationId, i) {
      const a = applications.get(applicationId)!;
      if (a.status !== 'APPROVED') throw new AppError('INVALID_STATE', 'Certificates can only be issued for APPROVED applications');
      const instr = instrumentOf(a);
      const id = randomUUID();
      for (const old of certificates.values()) {
        if (old.instrumentId === instr.id && ['VALID', 'EXPIRING_SOON'].includes(old.storedStatus)) {
          old.storedStatus = 'SUPERSEDED';
          old.supersededBy = { id, certificateNumber: i.certificateNumber };
        }
      }
      const owner = profiles.get(a.applicantId)!;
      certificates.set(id, {
        id,
        certificateNumber: i.certificateNumber,
        storedStatus: 'VALID',
        issueDate: i.issueDate,
        expiryDate: i.expiryDate,
        applicationId,
        instrumentId: instr.id,
        ownerId: a.applicantId,
        instrument: {
          instrumentType: instr.instrumentType,
          manufacturer: instr.manufacturer,
          model: instr.model,
          serialNumber: instr.serialNumber,
          capacity: instr.capacity,
          accuracyClass: instr.accuracyClass,
          location: instr.location,
          inspectionDate: null,
        },
        owner: { id: owner.id, fullName: owner.fullName, organization: owner.organization },
        issuedBy: { id: actorId, fullName: profiles.get(actorId)!.fullName },
        jurisdiction: { id: instr.jurisdictionId, code: 'PB-JAL-C', name: 'Jalandhar Central' },
        jurisdictionName: 'Jalandhar Central',
        keyId: i.keyId,
        signature: i.signature,
        pdfPath: null,
        revokedAt: null,
        revokedReason: null,
        supersededBy: null,
        createdAt: new Date().toISOString(),
      });
      setApplication(applicationId, { status: 'CERTIFICATE_ISSUED' });
      instruments.set(instr.id, { ...instr, status: 'verified' });
      return id;
    },
    async setPdfPath(_actorId, id, path) {
      const c = certificates.get(id)!;
      if (c.pdfPath === null) c.pdfPath = path;
    },
    async revoke(actorId, id, reason) {
      const c = certificates.get(id)!;
      if (c.storedStatus === 'REVOKED') throw new AppError('INVALID_STATE', 'Certificate is already revoked');
      if (c.storedStatus === 'SUPERSEDED') throw new AppError('INVALID_STATE', 'Certificate transition SUPERSEDED -> REVOKED is not allowed');
      c.storedStatus = 'REVOKED';
      c.revokedAt = new Date().toISOString();
      c.revokedReason = reason;
      void actorId;
    },
    async publicLookup(number) {
      const c = [...certificates.values()].find((x) => x.certificateNumber === number);
      if (!c) return null;
      return {
        certificateNumber: c.certificateNumber,
        status: c.storedStatus,
        issueDate: c.issueDate,
        expiryDate: c.expiryDate,
        signedSerialNumber: c.instrument.serialNumber,
        signature: c.signature,
        keyId: c.keyId,
        instrumentType: c.instrument.instrumentType,
        manufacturer: c.instrument.manufacturer,
        model: c.instrument.model,
        capacity: c.instrument.capacity,
        accuracyClass: c.instrument.accuracyClass,
        location: c.instrument.location,
        businessName: c.owner?.organization || null,
        jurisdictionName: c.jurisdictionName,
        revokedOn: c.revokedAt ? c.revokedAt.slice(0, 10) : null,
        supersededByNumber: c.supersededBy?.certificateNumber ?? null,
      };
    },
  };

  const certificateStorage: CertificateStorage = {
    async put(path, pdf) {
      if (fileStore.failPuts) throw new AppError('UPSTREAM_UNAVAILABLE', 'Could not store the certificate document. Try again.');
      certificateFiles.set(path, pdf);
    },
    async signedUrl(path, ttl, name) {
      return `https://storage.test/certificates/${path}?ttl=${ttl}&download=${encodeURIComponent(name)}`;
    },
  };

  const attachedPaths = () => new Set([...inspections.values()].flatMap((e) => e.photos.map((p) => p.storagePath)));

  const jobRepo: JobRepository = {
    /** Mirrors mv_run_expiry_sweep's reminder windows (30/15/0, idempotent). */
    async runDailyExpiry() {
      const today = todayInAppZone();
      let created = 0;
      for (const c of certificates.values()) {
        if (!['VALID', 'EXPIRING_SOON', 'EXPIRED'].includes(c.storedStatus)) continue;
        const left = daysBetween(today, c.expiryDate);
        if (left < -7 || left > 30) continue;
        const type = left > 15 ? 'DAY_30' : left > 0 ? 'DAY_15' : 'DAY_0';
        const key = `${c.id}:${type}:${c.expiryDate}`;
        if (reminders.has(key)) continue;
        created += 1;
        reminders.set(key, {
          id: randomUUID(),
          ownerId: c.ownerId,
          certificateId: c.id,
          type,
          dueDate: c.expiryDate,
          cycleExpiryDate: c.expiryDate,
          message: `Certificate ${c.certificateNumber} expires on ${c.expiryDate} (${left} days).`,
          readAt: null,
          createdAt: new Date(Date.now() + created).toISOString(),
          certificate: {
            id: c.id,
            certificateNumber: c.certificateNumber,
            storedStatus: c.storedStatus,
            expiryDate: c.expiryDate,
            instrumentId: c.instrumentId,
            instrumentLabel: `${c.instrument.manufacturer} ${c.instrument.model} (${c.instrument.serialNumber})`,
          },
        });
      }
      const result = { run_date: today, reminders_created: created, skipped: false };
      jobRuns.push({ action: 'job.expiry_sweep', at: new Date().toISOString(), result });
      return result;
    },
    async staleUploads(hours, limit) {
      const cutoff = Date.now() - hours * 3_600_000;
      const attached = attachedPaths();
      return [...uploadIntents.entries()]
        .filter(([p, i]) => i.createdAt < cutoff && !attached.has(p))
        .map(([p]) => p)
        .slice(0, limit);
    },
    async finishUploadCleanup(paths, removed) {
      const attached = attachedPaths();
      let n = 0;
      for (const p of paths) if (!attached.has(p) && uploadIntents.delete(p)) n += 1;
      jobRuns.push({ action: 'job.upload_cleanup', at: new Date().toISOString(), result: { files_removed: removed, intents_cleared: n } });
      return n;
    },
    async status() {
      return ['job.expiry_sweep', 'job.upload_cleanup'].map((action) => {
        const runs = jobRuns.filter((r) => r.action === action);
        const last = runs.at(-1);
        return { action, lastRunAt: last?.at ?? null, lastResult: last?.result ?? null, runsLast7Days: runs.length };
      });
    },
  };

  const reminderRepo: ReminderRepository = {
    async list(v, q) {
      // RLS: owner, or admin.
      const visible = [...reminders.values()].filter((r) => v.role === 'admin' || r.ownerId === v.userId);
      const live = visible.map((r) => {
        const c = certificates.get(r.certificateId)!;
        return { ...r, certificate: { ...r.certificate!, storedStatus: c.storedStatus } };
      });
      const rows = (q.unread ? live.filter((r) => r.readAt === null) : live).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const strip = rows.map(({ ownerId: _o, certificateId: _c, ...r }) => r);
      return { ...page(strip, q.page, q.pageSize), unreadCount: live.filter((r) => r.readAt === null).length };
    },
    async markRead(actorId, ids) {
      const actor = profiles.get(actorId);
      if (actor?.role !== 'merchant') throw new AppError('FORBIDDEN', 'You are not permitted to perform this action');
      let n = 0;
      for (const r of reminders.values()) {
        if (r.ownerId === actorId && r.readAt === null && (ids === null || ids.includes(r.id))) {
          r.readAt = new Date().toISOString();
          n += 1;
        }
      }
      return n;
    },
  };

  const evidence: EvidenceStorage = {
    async createUploadUrl(path) {
      return { signedUrl: `https://storage.test/upload/${path}?token=t`, token: 't', path };
    },
    async inspect(path) {
      const bytes = objects.get(path);
      return bytes ? { sizeBytes: bytes.length, head: bytes.slice(0, 16) } : null;
    },
    async remove(paths) {
      if (evidenceControl.failRemovals) return false;
      for (const p of paths) {
        objects.delete(p);
        removedObjects.push(p);
      }
      return true;
    },
    async signedDownloadUrls(paths) {
      return new Map(paths.map((p) => [p, `https://storage.test/download/${p}`]));
    },
  };

  return {
    instruments: instrumentRepo,
    applications: applicationRepo,
    assignments: assignmentRepo,
    inspections: inspectionRepo,
    labs: labRepo,
    evidence,
    audit: auditRepo,
    auditLog,
    certificates: certificateRepo,
    reminders: reminderRepo,
    jobs: jobRepo,
    uploadIntents,
    evidenceControl,
    reminderStore: reminders,
    certificateFiles: certificateStorage,
    certificateStore: certificates,
    storedPdfs: certificateFiles,
    fileStore,
    viewers,
    setApplication,
    /** Simulates the browser uploading bytes to a signed URL. */
    putObject: (path: string, bytes: Uint8Array) => objects.set(path, bytes),
    removedObjects,
  };
}
