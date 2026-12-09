import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AssignmentRepository,
  InspectionDraftInput,
  InspectionRepository,
  LabListQuery,
  LabReportInput,
  LabRepository,
  NewPhoto,
} from '../../deps.js';
import { fromDatabaseError, type PostgrestLikeError } from '../../lib/errors.js';
import type { Assignee, InspectionContext, LabAssignmentView, Page, RequestViewer } from '../../types/domain.js';
import type { UserClientFactory } from './client.js';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function check(error: PostgrestLikeError | null): void {
  if (error) throw fromDatabaseError(error);
}

function one(v: unknown): Row | null {
  if (Array.isArray(v)) return (v[0] as Row) ?? null;
  return (v as Row) ?? null;
}

export class SupabaseAssignmentRepository implements AssignmentRepository {
  constructor(private readonly service: SupabaseClient) {}

  async eligibleAssignees(applicationId: string, role: 'officer' | 'lab'): Promise<Assignee[]> {
    const { data, error } = await this.service.rpc('mv_eligible_assignees', {
      p_application_id: applicationId,
      p_role: role,
    });
    check(error);
    return ((data as Row[]) ?? []).map((r) => ({
      id: r.id,
      fullName: r.full_name,
      organization: r.organization,
      jurisdictionId: r.jurisdiction_id,
      openCases: r.open_cases,
    }));
  }

  async assignOfficer(actorId: string, applicationId: string, officerId: string): Promise<void> {
    const { error } = await this.service.rpc('mv_assign_officer', {
      p_actor_id: actorId,
      p_application_id: applicationId,
      p_officer_id: officerId,
    });
    check(error);
  }

  async assignLab(actorId: string, applicationId: string, labUserId: string): Promise<void> {
    const { error } = await this.service.rpc('mv_assign_lab', {
      p_actor_id: actorId,
      p_application_id: applicationId,
      p_lab_user_id: labUserId,
    });
    check(error);
  }
}

export class SupabaseInspectionRepository implements InspectionRepository {
  constructor(
    private readonly service: SupabaseClient,
    private readonly asUser: UserClientFactory
  ) {}

  async getCurrent(viewer: RequestViewer, applicationId: string): Promise<InspectionContext | null> {
    const db = this.asUser(viewer.accessToken);
    const { data: app, error } = await db
      .from('applications')
      .select('id, status, attempt_no, assigned_officer_id')
      .eq('id', applicationId)
      .maybeSingle();
    check(error);
    if (!app) return null;

    // RLS: other officers' drafts are invisible; merchants see SUBMITTED only.
    const { data: ins, error: insError } = await db
      .from('inspections')
      .select(
        'id, attempt_no, officer_id, status, inspection_date, result, remarks, checklist, observations, submitted_at, ' +
          'photos:inspection_photos(id, storage_path, caption, content_type, size_bytes, captured_at, created_at)'
      )
      .eq('application_id', applicationId)
      .eq('attempt_no', app.attempt_no)
      .maybeSingle();
    check(insError);

    const i = ins as Row | null;
    return {
      application: {
        id: app.id,
        status: app.status,
        attemptNo: app.attempt_no,
        assignedOfficerId: app.assigned_officer_id,
      },
      inspection: i
        ? {
            id: i.id,
            attemptNo: i.attempt_no,
            officerId: i.officer_id,
            status: i.status,
            inspectionDate: i.inspection_date,
            result: i.result,
            remarks: i.remarks,
            checklist: i.checklist ?? {},
            observations: i.observations ?? {},
            submittedAt: i.submitted_at,
          }
        : null,
      photos: ((i?.photos as Row[]) ?? [])
        .map((p) => ({
          id: p.id,
          storagePath: p.storage_path,
          caption: p.caption,
          contentType: p.content_type,
          sizeBytes: p.size_bytes,
          capturedAt: p.captured_at,
          createdAt: p.created_at,
        }))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    };
  }

  async saveDraft(actorId: string, applicationId: string, d: InspectionDraftInput): Promise<void> {
    const { error } = await this.service.rpc('mv_save_inspection_draft', {
      p_actor_id: actorId,
      p_application_id: applicationId,
      p_inspection_date: d.inspectionDate,
      p_checklist: d.checklist,
      p_observations: d.observations,
      p_remarks: d.remarks,
      p_result: d.result,
    });
    check(error);
  }

  async addPhoto(actorId: string, inspectionId: string, p: NewPhoto): Promise<void> {
    const { error } = await this.service.rpc('mv_add_inspection_photo', {
      p_actor_id: actorId,
      p_inspection_id: inspectionId,
      p_storage_path: p.storagePath,
      p_content_type: p.contentType,
      p_size_bytes: p.sizeBytes,
      p_caption: p.caption,
      p_captured_at: p.capturedAt,
    });
    check(error);
  }

  async removePhoto(actorId: string, photoId: string): Promise<string> {
    const { data, error } = await this.service.rpc('mv_remove_inspection_photo', {
      p_actor_id: actorId,
      p_photo_id: photoId,
    });
    check(error);
    return data as string;
  }

  async recordUploadIntent(actorId: string, inspectionId: string, path: string): Promise<void> {
    const { error } = await this.service.rpc('mv_record_upload_intent', {
      p_actor_id: actorId,
      p_inspection_id: inspectionId,
      p_storage_path: path,
    });
    check(error);
  }

  async submit(actorId: string, applicationId: string): Promise<void> {
    const { error } = await this.service.rpc('mv_submit_inspection', {
      p_actor_id: actorId,
      p_application_id: applicationId,
    });
    check(error);
  }
}

const LAB_SELECT = `
  id, status, attempt_no, assigned_at, lab_user_id,
  lab:profiles!lab_assignments_lab_user_id_fkey(id, full_name, organization),
  application:applications(id, application_number, status, attempt_no,
    instrument:instruments(id, instrument_type, manufacturer, model, serial_number, location)),
  report:lab_reports(findings, result, measurements, submitted_at)`;

function toLabView(r: Row): LabAssignmentView {
  const app = one(r.application);
  const instr = one(app?.instrument);
  const report = one(r.report);
  const lab = one(r.lab);
  return {
    id: r.id,
    status: r.status,
    attemptNo: r.attempt_no,
    assignedAt: r.assigned_at,
    labUserId: r.lab_user_id,
    lab: lab ? { id: lab.id, fullName: lab.full_name, organization: lab.organization } : null,
    application: app
      ? { id: app.id, applicationNumber: app.application_number, status: app.status, attemptNo: app.attempt_no }
      : null,
    instrument: instr
      ? {
          id: instr.id,
          instrumentType: instr.instrument_type,
          manufacturer: instr.manufacturer,
          model: instr.model,
          serialNumber: instr.serial_number,
          location: instr.location,
        }
      : null,
    report: report
      ? { findings: report.findings, result: report.result, measurements: report.measurements ?? {}, submittedAt: report.submitted_at }
      : null,
  };
}

export class SupabaseLabRepository implements LabRepository {
  constructor(
    private readonly service: SupabaseClient,
    private readonly asUser: UserClientFactory
  ) {}

  async list(viewer: RequestViewer, q: LabListQuery): Promise<Page<LabAssignmentView>> {
    const from = (q.page - 1) * q.pageSize;
    let query = this.asUser(viewer.accessToken).from('lab_assignments').select(LAB_SELECT, { count: 'exact' });
    if (viewer.role === 'lab') query = query.eq('lab_user_id', viewer.userId);
    if (q.status) query = query.eq('status', q.status);
    const { data, error, count } = await query
      .order('assigned_at', { ascending: false })
      .range(from, from + q.pageSize - 1);
    check(error);
    return { data: (data ?? []).map(toLabView), page: { page: q.page, pageSize: q.pageSize, total: count ?? 0 } };
  }

  async getById(viewer: RequestViewer, id: string): Promise<LabAssignmentView | null> {
    const { data, error } = await this.asUser(viewer.accessToken).from('lab_assignments').select(LAB_SELECT).eq('id', id).maybeSingle();
    check(error);
    return data ? toLabView(data) : null;
  }

  async forApplication(viewer: RequestViewer, applicationId: string): Promise<LabAssignmentView[]> {
    const { data, error } = await this.asUser(viewer.accessToken)
      .from('lab_assignments')
      .select(LAB_SELECT)
      .eq('application_id', applicationId)
      .order('assigned_at', { ascending: true });
    check(error);
    return (data ?? []).map(toLabView);
  }

  async submitReport(actorId: string, assignmentId: string, r: LabReportInput): Promise<void> {
    const { error } = await this.service.rpc('mv_submit_lab_report', {
      p_actor_id: actorId,
      p_lab_assignment_id: assignmentId,
      p_findings: r.findings,
      p_result: r.result,
      p_measurements: r.measurements,
    });
    check(error);
  }
}
