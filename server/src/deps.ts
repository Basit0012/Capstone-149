import type { AppConfig } from './config/env.js';
import type { Logger } from './lib/logger.js';
import type { ApplicationStatus } from './domain/workflow.js';
import type { Decision } from './domain/decision.js';
import type { CertificateStatus } from './domain/certificate.js';
import type {
  AccountStatus,
  Application,
  ApplicationDetail,
  Assignee,
  AuditEntry,
  Certificate,
  PublicCertificateRecord,
  Reminder,
  InspectionContext,
  LabAssignmentView,
  Instrument,
  InstrumentDetail,
  InstrumentStatus,
  InstrumentType,
  Jurisdiction,
  Page,
  Profile,
  RequestViewer,
  StaffRole,
  UserRole,
  VerificationType,
} from './types/domain.js';

/**
 * Everything the HTTP layer needs from the outside world. Production wiring
 * (Supabase) lives in src/services/supabase; tests supply in-memory fakes.
 */
export interface TokenVerifier {
  /** Returns the auth user id for a valid access token, or null if invalid/expired. */
  verify(accessToken: string): Promise<string | null>;
}

export type ProfileListQuery = {
  role?: UserRole | undefined;
  jurisdictionId?: string | undefined;
  search?: string | undefined;
  page: number;
  pageSize: number;
};

export type ProfileSelfUpdate = {
  fullName?: string | undefined;
  phone?: string | null | undefined;
  organization?: string | undefined;
};

export type AccessUpdate = {
  role: UserRole;
  canApprove: boolean;
  jurisdictionId: string | null;
  accountStatus: AccountStatus;
};

export type StaffInvite = {
  email: string;
  fullName: string;
  role: StaffRole;
  canApprove: boolean;
  jurisdictionId: string;
  organization: string;
  redirectTo: string;
};

export interface ProfileRepository {
  getById(id: string): Promise<Profile | null>;
  list(query: ProfileListQuery): Promise<Page<Profile>>;
  updateSelf(id: string, patch: ProfileSelfUpdate): Promise<Profile>;
  /** Calls mv_update_user_access (role checks + audit happen in the database). */
  updateAccess(actorId: string, userId: string, access: AccessUpdate): Promise<Profile>;
}

export interface UserAdminService {
  /** Invites a staff user via Supabase Auth and grants the role; rolls back on failure. */
  inviteStaff(actorId: string, invite: StaffInvite): Promise<Profile>;
}

export interface JurisdictionRepository {
  listActive(): Promise<Jurisdiction[]>;
  exists(id: string): Promise<boolean>;
}

export interface HealthProbe {
  database(): Promise<boolean>;
}

export type InstrumentInput = {
  instrumentType: InstrumentType;
  manufacturer: string;
  model: string;
  serialNumber: string;
  capacity: string;
  accuracyClass: string;
  location: string;
  jurisdictionId: string;
};

export type InstrumentListQuery = {
  status?: InstrumentStatus | undefined;
  jurisdictionId?: string | undefined;
  search?: string | undefined;
  sort: 'newest' | 'oldest' | 'serial';
  page: number;
  pageSize: number;
};

/**
 * Reads run with the caller's own access token so Supabase RLS scopes them;
 * writes call audited mv_* database functions with the service role.
 * Methods return null when a record does not exist OR is not visible.
 */
export interface InstrumentRepository {
  list(viewer: RequestViewer, query: InstrumentListQuery): Promise<Page<Instrument>>;
  getById(viewer: RequestViewer, id: string): Promise<InstrumentDetail | null>;
  register(viewer: RequestViewer, input: InstrumentInput): Promise<InstrumentDetail>;
  update(viewer: RequestViewer, id: string, patch: Partial<InstrumentInput>): Promise<InstrumentDetail>;
}

export type ApplicationListQuery = {
  statuses?: ApplicationStatus[] | undefined;
  jurisdictionId?: string | undefined;
  instrumentId?: string | undefined;
  unassigned?: boolean | undefined;
  assignedToMe?: boolean | undefined;
  search?: string | undefined;
  sort: 'newest' | 'oldest';
  page: number;
  pageSize: number;
};

export type ApplicationInput = {
  instrumentId: string;
  verificationType: VerificationType;
  notes: string;
};

export interface ApplicationRepository {
  list(viewer: RequestViewer, query: ApplicationListQuery): Promise<Page<Application>>;
  getById(viewer: RequestViewer, id: string): Promise<ApplicationDetail | null>;
  create(viewer: RequestViewer, input: ApplicationInput): Promise<ApplicationDetail>;
  resubmit(viewer: RequestViewer, id: string, notes: string): Promise<ApplicationDetail>;
  decide(viewer: RequestViewer, id: string, decision: Decision, reason: string | null): Promise<ApplicationDetail>;
}

// ---------------------------------------------------------------------------
// Phase 5: assignment, inspections, laboratories, evidence storage
// ---------------------------------------------------------------------------
export interface AssignmentRepository {
  eligibleAssignees(applicationId: string, role: 'officer' | 'lab'): Promise<Assignee[]>;
  assignOfficer(actorId: string, applicationId: string, officerId: string): Promise<void>;
  assignLab(actorId: string, applicationId: string, labUserId: string): Promise<void>;
}

export type InspectionDraftInput = {
  inspectionDate: string | null;
  result: 'PASS' | 'FAIL' | null;
  remarks: string;
  checklist: Record<string, 'pass' | 'fail' | 'na'>;
  observations: Record<string, string>;
};

export type NewPhoto = {
  storagePath: string;
  contentType: string;
  sizeBytes: number;
  caption: string;
  capturedAt: string | null;
};

export interface InspectionRepository {
  /** Current attempt as visible to the viewer (RLS); null if the application is not visible. */
  getCurrent(viewer: RequestViewer, applicationId: string): Promise<InspectionContext | null>;
  saveDraft(actorId: string, applicationId: string, draft: InspectionDraftInput): Promise<void>;
  addPhoto(actorId: string, inspectionId: string, photo: NewPhoto): Promise<void>;
  /** Returns the storage path of the removed photo. */
  removePhoto(actorId: string, photoId: string): Promise<string>;
  submit(actorId: string, applicationId: string): Promise<void>;
  /** Records a handed-out upload URL so unattached uploads can be cleaned up. */
  recordUploadIntent(actorId: string, inspectionId: string, path: string): Promise<void>;
}

export type LabListQuery = { status?: 'ASSIGNED' | 'REPORTED' | undefined; page: number; pageSize: number };
export type LabReportInput = { findings: string; result: 'PASS' | 'FAIL'; measurements: Record<string, string> };

export interface LabRepository {
  list(viewer: RequestViewer, query: LabListQuery): Promise<Page<LabAssignmentView>>;
  getById(viewer: RequestViewer, id: string): Promise<LabAssignmentView | null>;
  /** All lab assignments of one application visible to the viewer, oldest first. */
  forApplication(viewer: RequestViewer, applicationId: string): Promise<LabAssignmentView[]>;
  submitReport(actorId: string, assignmentId: string, report: LabReportInput): Promise<void>;
}

export type StoredObjectInfo = { sizeBytes: number; head: Uint8Array };

export interface EvidenceStorage {
  createUploadUrl(path: string): Promise<{ signedUrl: string; token: string; path: string }>;
  /** Actual size and first bytes of an uploaded object, or null if it does not exist. */
  inspect(path: string): Promise<StoredObjectInfo | null>;
  /** Deletes objects; resolves false (and logs) instead of throwing on failure. */
  remove(paths: string[]): Promise<boolean>;
  signedDownloadUrls(paths: string[], ttlSeconds: number): Promise<Map<string, string>>;
}

// ---------------------------------------------------------------------------
// Phase 6: audit trail
// ---------------------------------------------------------------------------
export type AuditListQuery = {
  action?: string | undefined;
  entityType?: string | undefined;
  entityId?: string | undefined;
  actorId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page: number;
  pageSize: number;
};

export interface AuditRepository {
  /** Read through the caller's session: RLS limits audit_logs to admins. */
  list(viewer: RequestViewer, query: AuditListQuery): Promise<Page<AuditEntry>>;
  /** Every audit event of one case (application, inspection, certificate). */
  caseTrail(applicationId: string): Promise<AuditEntry[]>;
}

// ---------------------------------------------------------------------------
// Phase 7: certificates
// ---------------------------------------------------------------------------
export type CertificateListQuery = {
  statuses?: string[] | undefined;
  search?: string | undefined;
  expiringWithinDays?: number | undefined;
  page: number;
  pageSize: number;
};

/** Raw certificate row fields the service needs (status as stored). */
export type CertificateRow = Omit<Certificate, 'status' | 'daysToExpiry' | 'hasPdf' | 'verifyUrl' | 'allowedActions'> & {
  storedStatus: CertificateStatus;
  signature: string;
  pdfPath: string | null;
};

export type IssueInput = {
  certificateNumber: string;
  issueDate: string;
  expiryDate: string;
  signature: string;
  keyId: string;
};

export interface CertificateRepository {
  list(viewer: RequestViewer, query: CertificateListQuery): Promise<Page<CertificateRow>>;
  /** RLS-scoped read; null if the viewer cannot see it. */
  getById(viewer: RequestViewer, id: string): Promise<CertificateRow | null>;
  /** Service-role read used only to render the PDF after access was checked. */
  documentSource(id: string): Promise<CertificateRow | null>;
  reserveNumber(): Promise<string>;
  /** Returns the new certificate id. */
  issue(actorId: string, applicationId: string, input: IssueInput): Promise<string>;
  setPdfPath(actorId: string, certificateId: string, path: string): Promise<void>;
  revoke(actorId: string, certificateId: string, reason: string): Promise<void>;
  publicLookup(certificateNumber: string): Promise<PublicCertificateRecord | null>;
}

export interface CertificateStorage {
  /** Stores the PDF; succeeds if an identical object already exists at the path. */
  put(path: string, pdf: Uint8Array): Promise<void>;
  signedUrl(path: string, ttlSeconds: number, downloadName: string): Promise<string>;
}

// ---------------------------------------------------------------------------
// Phase 8: reminders and scheduled jobs
// ---------------------------------------------------------------------------
export type ReminderListQuery = { unread?: boolean | undefined; page: number; pageSize: number };

export type ReminderRow = Omit<Reminder, 'resolved' | 'action' | 'certificate'> & {
  certificate: (Omit<NonNullable<Reminder['certificate']>, 'status'> & { storedStatus: CertificateStatus }) | null;
};

export interface ReminderRepository {
  list(viewer: RequestViewer, query: ReminderListQuery): Promise<Page<ReminderRow> & { unreadCount: number }>;
  /** ids null = all of the actor's unread reminders. Returns how many changed. */
  markRead(actorId: string, ids: string[] | null): Promise<number>;
}

export type JobRecord = { action: string; lastRunAt: string | null; lastResult: Record<string, unknown> | null; runsLast7Days: number };

export interface JobRepository {
  runDailyExpiry(): Promise<Record<string, unknown>>;
  staleUploads(olderThanHours: number, limit: number): Promise<string[]>;
  finishUploadCleanup(paths: string[], removed: number): Promise<number>;
  status(): Promise<JobRecord[]>;
}

export type ChatbotFeedbackCategory = 'helpful' | 'not_helpful' | 'wrong' | 'other';

export type ChatbotFeedbackSummaryRow = {
  faqId: string | null;
  helpful: number;
  notHelpful: number;
  wrong: number;
  other: number;
  total: number;
};

export type ChatbotFeedbackComment = {
  id: string;
  faqId: string | null;
  category: ChatbotFeedbackCategory;
  feedback: string;
  createdAt: string;
};

export interface ChatbotFeedbackRepository {
  /** actorId is null for anonymous visitors. */
  record(actorId: string | null, input: { category: ChatbotFeedbackCategory; feedback: string; faqId: string | null }): Promise<string>;
  summary(actorId: string, days: number): Promise<ChatbotFeedbackSummaryRow[]>;
  recent(actorId: string, limit: number): Promise<ChatbotFeedbackComment[]>;
}

export type AppDeps = {
  config: AppConfig;
  logger: Logger;
  tokens: TokenVerifier;
  profiles: ProfileRepository;
  users: UserAdminService;
  jurisdictions: JurisdictionRepository;
  health: HealthProbe;
  instruments: InstrumentRepository;
  applications: ApplicationRepository;
  assignments: AssignmentRepository;
  inspections: InspectionRepository;
  labs: LabRepository;
  evidence: EvidenceStorage;
  audit: AuditRepository;
  certificates: CertificateRepository;
  certificateFiles: CertificateStorage;
  reminders: ReminderRepository;
  jobs: JobRepository;
  chatbotFeedback: ChatbotFeedbackRepository;
  /** Optional LLM wording for FAQ answers; null/undefined = FAQ text only. */
  answerWriter?: import('./modules/chatbot/llm.js').AnswerWriter | null;
  /** In-process job runner/scheduler; created by the composition root. */
  jobRunner?: import('./jobs/runner.js').JobRunner;
};
