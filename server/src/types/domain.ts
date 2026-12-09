export const USER_ROLES = ['merchant', 'admin', 'officer', 'lab'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const STAFF_ROLES = ['admin', 'officer', 'lab'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ACCOUNT_STATUSES = ['active', 'suspended'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export type Profile = {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  organization: string;
  role: UserRole;
  canApprove: boolean;
  accountStatus: AccountStatus;
  jurisdictionId: string | null;
  createdAt: string;
};

export type Jurisdiction = {
  id: string;
  code: string;
  name: string;
  stateCode: string;
  districtCode: string | null;
};

/** Identity attached to every authenticated request (derived from the verified token). */
export type AuthContext = {
  userId: string;
  email: string;
  role: UserRole;
  canApprove: boolean;
  jurisdictionId: string | null;
};

/** Authenticated identity plus the caller's own access token, used for RLS-scoped reads. */
export type RequestViewer = AuthContext & { accessToken: string };

export const INSTRUMENT_TYPES = [
  'weighing_scale',
  'fuel_dispenser',
  'weighbridge',
  'bench_balance',
  'flow_meter',
  'other',
] as const;
export type InstrumentType = (typeof INSTRUMENT_TYPES)[number];

export const INSTRUMENT_STATUSES = [
  'registered',
  'pending_verification',
  'verified',
  'expiring_soon',
  'expired',
  'rejected',
  'revoked',
] as const;
export type InstrumentStatus = (typeof INSTRUMENT_STATUSES)[number];

export const VERIFICATION_TYPES = ['initial', 'periodic', 'reverification', 'repair'] as const;
export type VerificationType = (typeof VERIFICATION_TYPES)[number];

export type PersonRef = { id: string; fullName: string; organization?: string; phone?: string | null };
export type JurisdictionRef = { id: string; code: string; name: string };

export type Instrument = {
  id: string;
  ownerId: string;
  owner: PersonRef | null;
  instrumentType: InstrumentType;
  manufacturer: string;
  model: string;
  serialNumber: string;
  capacity: string;
  accuracyClass: string;
  location: string;
  jurisdiction: JurisdictionRef | null;
  jurisdictionId: string;
  status: InstrumentStatus;
  createdAt: string;
  updatedAt: string;
};

export type ApplicationSummary = {
  id: string;
  applicationNumber: string;
  status: import('../domain/workflow.js').ApplicationStatus;
  attemptNo: number;
  verificationType: VerificationType;
  submittedAt: string;
  updatedAt: string;
};

export type InstrumentDetail = Instrument & {
  applications: ApplicationSummary[];
  hasCertificate: boolean;
  allowedActions: import('../domain/workflow.js').InstrumentAction[];
};

export type Application = ApplicationSummary & {
  applicantId: string;
  assignedOfficerId: string | null;
  applicantNotes: string;
  decisionReason: string | null;
  decidedAt: string | null;
  assignedAt: string | null;
  createdAt: string;
  instrument: Pick<Instrument, 'id' | 'instrumentType' | 'manufacturer' | 'model' | 'serialNumber' | 'location' | 'status'> | null;
  applicant: PersonRef | null;
  assignedOfficer: PersonRef | null;
  decidedBy: PersonRef | null;
  jurisdiction: JurisdictionRef | null;
};

export type StatusHistoryEntry = {
  attemptNo: number;
  fromStatus: string | null;
  toStatus: string;
  reason: string | null;
  actorName: string | null;
  at: string;
};

export type InspectionSummary = {
  id: string;
  attemptNo: number;
  status: 'DRAFT' | 'SUBMITTED';
  inspectionDate: string | null;
  result: 'PASS' | 'FAIL' | null;
  remarks: string;
  observations: Record<string, unknown>;
  submittedAt: string | null;
  officerName: string | null;
};

export type ApplicationDetail = Application & {
  history: StatusHistoryEntry[];
  inspections: InspectionSummary[];
  allowedActions: import('../domain/workflow.js').ApplicationAction[];
};

export type Assignee = {
  id: string;
  fullName: string;
  organization: string;
  jurisdictionId: string | null;
  openCases: number;
};

export type InspectionRecord = {
  id: string;
  attemptNo: number;
  officerId: string;
  status: 'DRAFT' | 'SUBMITTED';
  inspectionDate: string | null;
  result: 'PASS' | 'FAIL' | null;
  remarks: string;
  checklist: Record<string, 'pass' | 'fail' | 'na'>;
  observations: Record<string, string>;
  submittedAt: string | null;
};

export type PhotoRecord = {
  id: string;
  storagePath: string;
  caption: string;
  contentType: string;
  sizeBytes: number;
  capturedAt: string | null;
  createdAt: string;
};

/** The current attempt's inspection as the caller is allowed to see it. */
export type InspectionContext = {
  application: { id: string; status: import('../domain/workflow.js').ApplicationStatus; attemptNo: number; assignedOfficerId: string | null };
  inspection: InspectionRecord | null;
  photos: PhotoRecord[];
};

export type InspectionView = {
  application: InspectionContext['application'];
  inspection: InspectionRecord | null;
  /** Short-lived signed URLs; null if a URL could not be created. */
  photos: Array<Omit<PhotoRecord, 'storagePath'> & { url: string | null }>;
  /** True only for the assigned officer while the inspection can still change. */
  canEdit: boolean;
  /** What still blocks submission (shown to the assigned officer only). */
  missing: Array<{ path: string; message: string }>;
};

export type LabAssignmentView = {
  id: string;
  status: 'ASSIGNED' | 'REPORTED';
  attemptNo: number;
  assignedAt: string;
  labUserId: string;
  lab: PersonRef | null;
  application: { id: string; applicationNumber: string; status: string; attemptNo: number } | null;
  instrument: { id: string; instrumentType: string; manufacturer: string; model: string; serialNumber: string; location: string } | null;
  report: { findings: string; result: 'PASS' | 'FAIL'; measurements: Record<string, string>; submittedAt: string } | null;
};

export type AuditEntry = {
  id: number;
  action: string;
  entityType: string;
  entityId: string | null;
  actor: { id: string; fullName: string; role: UserRole } | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  createdAt: string;
};

/** Everything an approver needs on one screen. */
export type DecisionReview = {
  application: ApplicationDetail;
  inspection: InspectionView;
  labs: LabAssignmentView[];
  approveBlockers: string[];
  canReject: boolean;
  /** False when the viewer may not decide this case (e.g. they inspected it). */
  canDecide: boolean;
};

export type Certificate = {
  id: string;
  certificateNumber: string;
  /** Effective status as of today (see domain/certificate.ts). */
  status: import('../domain/certificate.js').CertificateStatus;
  issueDate: string;
  expiryDate: string;
  daysToExpiry: number;
  applicationId: string;
  instrumentId: string;
  ownerId: string;
  instrument: {
    instrumentType: string;
    manufacturer: string;
    model: string;
    serialNumber: string;
    capacity: string;
    accuracyClass: string;
    location: string;
    inspectionDate: string | null;
  };
  owner: PersonRef | null;
  issuedBy: PersonRef | null;
  jurisdiction: JurisdictionRef | null;
  keyId: string;
  revokedAt: string | null;
  revokedReason: string | null;
  supersededBy: { id: string; certificateNumber: string } | null;
  hasPdf: boolean;
  verifyUrl: string;
  allowedActions: import('../domain/certificate.js').CertificateAction[];
  createdAt: string;
};

/** Row shape behind the public verification page (no personal data beyond business name). */
export type PublicCertificateRecord = {
  certificateNumber: string;
  status: import('../domain/certificate.js').CertificateStatus;
  issueDate: string;
  expiryDate: string;
  signedSerialNumber: string;
  signature: string;
  keyId: string;
  instrumentType: string;
  manufacturer: string;
  model: string;
  capacity: string;
  accuracyClass: string;
  location: string;
  businessName: string | null;
  jurisdictionName: string;
  revokedOn: string | null;
  supersededByNumber: string | null;
};

export type ReminderType = 'DAY_30' | 'DAY_15' | 'DAY_0';

export type Reminder = {
  id: string;
  type: ReminderType;
  dueDate: string;
  cycleExpiryDate: string;
  message: string;
  readAt: string | null;
  createdAt: string;
  certificate: {
    id: string;
    certificateNumber: string;
    status: import('../domain/certificate.js').CertificateStatus;
    expiryDate: string;
    instrumentId: string;
    instrumentLabel: string;
  } | null;
  /** The certificate was replaced or revoked since; nothing left to do. */
  resolved: boolean;
  /** What the merchant should do next. */
  action: 'applyForReverification' | null;
};

export type JobName = 'expiry-sweep' | 'upload-cleanup';

export type JobStatus = {
  name: JobName;
  description: string;
  lastRunAt: string | null;
  lastResult: Record<string, unknown> | null;
  runsLast7Days: number;
  nextRunAt: string | null;
  running: boolean;
};

export type Page<T> = {
  data: T[];
  page: { page: number; pageSize: number; total: number };
};
