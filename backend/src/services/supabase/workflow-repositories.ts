import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ApplicationInput,
  ApplicationListQuery,
  ApplicationRepository,
  InstrumentInput,
  InstrumentListQuery,
  InstrumentRepository,
} from '../../deps.js';
import { applicationActions, instrumentActions, OPEN_STATUSES, type ApplicationStatus } from '../../domain/workflow.js';
import type { Decision } from '../../domain/decision.js';
import { AppError, fromDatabaseError, type PostgrestLikeError } from '../../lib/errors.js';
import type {
  Application,
  ApplicationDetail,
  ApplicationSummary,
  Instrument,
  InstrumentDetail,
  JurisdictionRef,
  Page,
  PersonRef,
  RequestViewer,
} from '../../types/domain.js';
import type { UserClientFactory } from './client.js';

/* eslint-disable @typescript-eslint/no-explicit-any -- rows are untyped without generated DB types */
type Row = Record<string, any>;

function check(error: PostgrestLikeError | null): void {
  if (error) throw fromDatabaseError(error);
}

function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** PostgREST returns a to-one embed as an object (or null when RLS hides it). */
function one(v: unknown): Row | null {
  if (Array.isArray(v)) return (v[0] as Row) ?? null;
  return (v as Row) ?? null;
}

const person = (r: Row | null): PersonRef | null =>
  r ? { id: r.id, fullName: r.full_name, organization: r.organization ?? undefined, phone: r.phone ?? undefined } : null;

const jurisdiction = (r: Row | null): JurisdictionRef | null => (r ? { id: r.id, code: r.code, name: r.name } : null);

// ---------------------------------------------------------------------------
// Instruments
// ---------------------------------------------------------------------------
const INSTRUMENT_SELECT = `
  id, owner_id, instrument_type, manufacturer, model, serial_number, capacity, accuracy_class,
  location, jurisdiction_id, status, created_at, updated_at,
  owner:profiles!instruments_owner_id_fkey(id, full_name, organization, phone),
  jurisdiction:jurisdictions(id, code, name)`;

function toInstrument(r: Row): Instrument {
  return {
    id: r.id,
    ownerId: r.owner_id,
    owner: person(one(r.owner)),
    instrumentType: r.instrument_type,
    manufacturer: r.manufacturer,
    model: r.model,
    serialNumber: r.serial_number,
    capacity: r.capacity,
    accuracyClass: r.accuracy_class,
    location: r.location,
    jurisdictionId: r.jurisdiction_id,
    jurisdiction: jurisdiction(one(r.jurisdiction)),
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function toSummary(r: Row): ApplicationSummary {
  return {
    id: r.id,
    applicationNumber: r.application_number,
    status: r.status,
    attemptNo: r.attempt_no,
    verificationType: r.verification_type,
    submittedAt: r.submitted_at,
    updatedAt: r.updated_at,
  };
}

export class SupabaseInstrumentRepository implements InstrumentRepository {
  constructor(
    private readonly service: SupabaseClient,
    private readonly asUser: UserClientFactory
  ) {}

  async list(viewer: RequestViewer, q: InstrumentListQuery): Promise<Page<Instrument>> {
    const from = (q.page - 1) * q.pageSize;
    let query = this.asUser(viewer.accessToken).from('instruments').select(INSTRUMENT_SELECT, { count: 'exact' });
    // RLS already scopes rows; the explicit owner filter is defense in depth.
    if (viewer.role === 'merchant') query = query.eq('owner_id', viewer.userId);
    if (q.status) query = query.eq('status', q.status);
    if (q.jurisdictionId) query = query.eq('jurisdiction_id', q.jurisdictionId);
    if (q.search) {
      const p = likePattern(q.search);
      query = query.or(
        `serial_number.ilike."${p}",manufacturer.ilike."${p}",model.ilike."${p}",location.ilike."${p}"`
      );
    }
    query =
      q.sort === 'serial'
        ? query.order('serial_number', { ascending: true })
        : query.order('created_at', { ascending: q.sort === 'oldest' });
    const { data, error, count } = await query.range(from, from + q.pageSize - 1);
    check(error);
    return { data: (data ?? []).map(toInstrument), page: { page: q.page, pageSize: q.pageSize, total: count ?? 0 } };
  }

  async getById(viewer: RequestViewer, id: string): Promise<InstrumentDetail | null> {
    const db = this.asUser(viewer.accessToken);
    const { data, error } = await db.from('instruments').select(INSTRUMENT_SELECT).eq('id', id).maybeSingle();
    check(error);
    if (!data) return null;

    const [apps, certs] = await Promise.all([
      db
        .from('applications')
        .select('id, application_number, status, attempt_no, verification_type, submitted_at, updated_at')
        .eq('instrument_id', id)
        .order('submitted_at', { ascending: false })
        .limit(50),
      db.from('certificates').select('id', { count: 'exact', head: true }).eq('instrument_id', id),
    ]);
    check(apps.error);
    check(certs.error);

    const instrument = toInstrument(data);
    const applications = (apps.data ?? []).map(toSummary);
    const hasCertificate = (certs.count ?? 0) > 0;
    const hasOpenApplication = applications.some((a) => OPEN_STATUSES.includes(a.status));
    return {
      ...instrument,
      applications,
      hasCertificate,
      allowedActions: instrumentActions({ ...instrument, hasCertificate, hasOpenApplication }, viewer),
    };
  }

  async register(viewer: RequestViewer, input: InstrumentInput): Promise<InstrumentDetail> {
    const { data, error } = await this.service
      .rpc('mv_register_instrument', {
        p_actor_id: viewer.userId,
        p_instrument_type: input.instrumentType,
        p_manufacturer: input.manufacturer,
        p_model: input.model,
        p_serial_number: input.serialNumber,
        p_capacity: input.capacity,
        p_accuracy_class: input.accuracyClass,
        p_location: input.location,
        p_jurisdiction_id: input.jurisdictionId,
      })
      .single();
    check(error);
    return this.mustGet(viewer, (data as Row).id);
  }

  async update(viewer: RequestViewer, id: string, patch: Partial<InstrumentInput>): Promise<InstrumentDetail> {
    const { error } = await this.service.rpc('mv_update_instrument', {
      p_actor_id: viewer.userId,
      p_instrument_id: id,
      p_instrument_type: patch.instrumentType ?? null,
      p_manufacturer: patch.manufacturer ?? null,
      p_model: patch.model ?? null,
      p_serial_number: patch.serialNumber ?? null,
      p_capacity: patch.capacity ?? null,
      p_accuracy_class: patch.accuracyClass ?? null,
      p_location: patch.location ?? null,
      p_jurisdiction_id: patch.jurisdictionId ?? null,
    });
    check(error);
    return this.mustGet(viewer, id);
  }

  private async mustGet(viewer: RequestViewer, id: string): Promise<InstrumentDetail> {
    const detail = await this.getById(viewer, id);
    if (!detail) throw new AppError('INTERNAL', 'Saved instrument could not be read back');
    return detail;
  }
}

// ---------------------------------------------------------------------------
// Applications
// ---------------------------------------------------------------------------
const APPLICATION_SELECT = `
  id, application_number, status, attempt_no, verification_type, applicant_notes, decision_reason,
  decided_at, submitted_at, assigned_at, created_at, updated_at, applicant_id, assigned_officer_id,
  instrument:instruments(id, instrument_type, manufacturer, model, serial_number, location, status),
  applicant:profiles!applications_applicant_id_fkey(id, full_name, organization, phone),
  assigned_officer:profiles!applications_assigned_officer_id_fkey(id, full_name),
  decided_by_profile:profiles!applications_decided_by_fkey(id, full_name),
  jurisdiction:jurisdictions(id, code, name)`;

function toApplication(r: Row): Application {
  const instr = one(r.instrument);
  return {
    ...toSummary(r),
    applicantId: r.applicant_id,
    assignedOfficerId: r.assigned_officer_id,
    applicantNotes: r.applicant_notes,
    decisionReason: r.decision_reason,
    decidedAt: r.decided_at,
    assignedAt: r.assigned_at,
    createdAt: r.created_at,
    instrument: instr
      ? {
          id: instr.id,
          instrumentType: instr.instrument_type,
          manufacturer: instr.manufacturer,
          model: instr.model,
          serialNumber: instr.serial_number,
          location: instr.location,
          status: instr.status,
        }
      : null,
    applicant: person(one(r.applicant)),
    assignedOfficer: person(one(r.assigned_officer)),
    decidedBy: person(one(r.decided_by_profile)),
    jurisdiction: jurisdiction(one(r.jurisdiction)),
  };
}

export class SupabaseApplicationRepository implements ApplicationRepository {
  constructor(
    private readonly service: SupabaseClient,
    private readonly asUser: UserClientFactory
  ) {}

  async list(viewer: RequestViewer, q: ApplicationListQuery): Promise<Page<Application>> {
    const from = (q.page - 1) * q.pageSize;
    let query = this.asUser(viewer.accessToken).from('applications').select(APPLICATION_SELECT, { count: 'exact' });
    if (viewer.role === 'merchant') query = query.eq('applicant_id', viewer.userId);
    if (q.assignedToMe) query = query.eq('assigned_officer_id', viewer.userId);
    if (q.statuses?.length) query = query.in('status', q.statuses);
    if (q.jurisdictionId) query = query.eq('jurisdiction_id', q.jurisdictionId);
    if (q.instrumentId) query = query.eq('instrument_id', q.instrumentId);
    if (q.unassigned) query = query.is('assigned_officer_id', null);
    if (q.search) query = query.ilike('application_number', likePattern(q.search));
    const { data, error, count } = await query
      .order('submitted_at', { ascending: q.sort === 'oldest' })
      .range(from, from + q.pageSize - 1);
    check(error);
    return { data: (data ?? []).map(toApplication), page: { page: q.page, pageSize: q.pageSize, total: count ?? 0 } };
  }

  async getById(viewer: RequestViewer, id: string): Promise<ApplicationDetail | null> {
    const db = this.asUser(viewer.accessToken);
    const { data, error } = await db.from('applications').select(APPLICATION_SELECT).eq('id', id).maybeSingle();
    check(error);
    if (!data) return null;

    const [history, inspections] = await Promise.all([
      db
        .from('application_status_history')
        .select('attempt_no, from_status, to_status, reason, created_at, actor:profiles(full_name)')
        .eq('application_id', id)
        .order('id', { ascending: true }),
      // RLS hides other officers' drafts; merchants only ever see SUBMITTED inspections.
      db
        .from('inspections')
        .select('id, attempt_no, status, inspection_date, result, remarks, observations, submitted_at, officer:profiles(full_name)')
        .eq('application_id', id)
        .order('attempt_no', { ascending: true }),
    ]);
    check(history.error);
    check(inspections.error);

    const app = toApplication(data);
    return {
      ...app,
      history: (history.data ?? []).map((h: Row) => ({
        attemptNo: h.attempt_no,
        fromStatus: h.from_status,
        toStatus: h.to_status,
        reason: h.reason,
        actorName: one(h.actor)?.full_name ?? null,
        at: h.created_at,
      })),
      inspections: (inspections.data ?? []).map((i: Row) => ({
        id: i.id,
        attemptNo: i.attempt_no,
        status: i.status,
        inspectionDate: i.inspection_date,
        result: i.result,
        remarks: i.remarks,
        observations: i.observations ?? {},
        submittedAt: i.submitted_at,
        officerName: one(i.officer)?.full_name ?? null,
      })),
      allowedActions: applicationActions(
        { status: app.status as ApplicationStatus, applicantId: app.applicantId, assignedOfficerId: app.assignedOfficerId },
        viewer
      ),
    };
  }

  async create(viewer: RequestViewer, input: ApplicationInput): Promise<ApplicationDetail> {
    const { data, error } = await this.service
      .rpc('mv_create_application', {
        p_actor_id: viewer.userId,
        p_instrument_id: input.instrumentId,
        p_verification_type: input.verificationType,
        p_notes: input.notes,
      })
      .single();
    check(error);
    return this.mustGet(viewer, (data as Row).id);
  }

  async resubmit(viewer: RequestViewer, id: string, notes: string): Promise<ApplicationDetail> {
    const { error } = await this.service.rpc('mv_resubmit_application', {
      p_actor_id: viewer.userId,
      p_application_id: id,
      p_notes: notes,
    });
    check(error);
    return this.mustGet(viewer, id);
  }

  async decide(viewer: RequestViewer, id: string, decision: Decision, reason: string | null): Promise<ApplicationDetail> {
    const { error } = await this.service.rpc('mv_decide_application', {
      p_actor_id: viewer.userId,
      p_application_id: id,
      p_decision: decision,
      p_reason: reason,
    });
    check(error);
    return this.mustGet(viewer, id);
  }

  private async mustGet(viewer: RequestViewer, id: string): Promise<ApplicationDetail> {
    const detail = await this.getById(viewer, id);
    if (!detail) throw new AppError('INTERNAL', 'Saved application could not be read back');
    return detail;
  }
}
